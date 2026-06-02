import os
import uuid
import tempfile
import shutil

from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from langchain_community.document_loaders import (
    PyPDFLoader,
    WebBaseLoader,
)

from langchain_text_splitters import RecursiveCharacterTextSplitter

from langchain_google_genai import (
    GoogleGenerativeAIEmbeddings,
    ChatGoogleGenerativeAI,
)

from langchain_community.vectorstores import FAISS

from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnablePassthrough
from langchain_core.output_parsers import StrOutputParser

# =====================================================
# APP
# =====================================================

app = FastAPI(title="ByteHearts Chat AI Backend")

# =====================================================
# CORS (Allow Asterisk for robust local development)
# =====================================================

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# =====================================================
# ENV & PERSISTENCE CONFIG
# =====================================================

GEMINI_API_KEY = "YOUR_GOOGLE_GEMINI_API_KEY_HERE"

if not GEMINI_API_KEY:
    raise Exception("Missing Gemini API Key")

# Store persistent vector stores in faiss_sessions directory
PERSIST_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "faiss_sessions"
)

os.makedirs(PERSIST_DIR, exist_ok=True)

# =====================================================
# SCHEMAS
# =====================================================

class UrlPayload(BaseModel):
    url: str


class ChatPayload(BaseModel):
    session_id: str
    message: str


# =====================================================
# GEMINI & EMBEDDINGS LOADER
# =====================================================

def get_embeddings_and_llm():
    embeddings = GoogleGenerativeAIEmbeddings(
        model="models/gemini-embedding-2",
        google_api_key=GEMINI_API_KEY,
    )

    llm = ChatGoogleGenerativeAI(
        model="gemini-2.5-flash",
        temperature=0.3,
        google_api_key=GEMINI_API_KEY,
    )

    return embeddings, llm


# =====================================================
# DOCUMENT SANITIZATION (Prevents DB validation crashes)
# =====================================================

def split_docs(documents):
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=1000,
        chunk_overlap=200,
    )

    docs = splitter.split_documents(documents)
    cleaned = []

    for doc in docs:
        text = doc.page_content.strip()
        if text:
            doc.page_content = text
            # Sanitize and flatten metadata to prevent Chroma/FAISS nested object errors
            doc.metadata = {
                "source": str(
                    doc.metadata.get("source", "unknown")
                )
            }
            cleaned.append(doc)

    return cleaned


# =====================================================
# ENDPOINTS
# =====================================================

@app.get("/")
def home():
    return {
        "status": "online",
        "message": "Welcome to the ByteHearts Chat AI Backend API!"
    }


# -----------------------------------------------------
# PDF UPLOAD
# -----------------------------------------------------

@app.post("/api/upload-pdf")
async def upload_pdf(file: UploadFile = File(...)):
    temp_path = None
    try:
        if not file.filename.lower().endswith(".pdf"):
            raise HTTPException(
                status_code=400,
                detail="Only PDF documents are allowed."
            )

        session_id = str(uuid.uuid4())
        session_path = os.path.join(PERSIST_DIR, session_id)

        # Securely write uploaded stream to a temp file
        with tempfile.NamedTemporaryFile(
            delete=False,
            suffix=".pdf"
        ) as tmp:
            content = await file.read()
            tmp.write(content)
            temp_path = tmp.name

        # Parse text content from PDF
        loader = PyPDFLoader(temp_path)
        documents = loader.load()

        if not documents:
            raise Exception("No readable text found in the PDF.")

        # Chunk documents & sanitize metadata
        docs = split_docs(documents)

        if not docs:
            raise Exception("PDF contains no readable text chunks.")

        # Compute embeddings and save FAISS index locally
        embeddings, _ = get_embeddings_and_llm()
        vectorstore = FAISS.from_documents(docs, embeddings)
        vectorstore.save_local(session_path)

        return {
            "success": True,
            "status": "success",
            "session_id": session_id,
            "message": "PDF processed successfully"
        }

    except Exception as e:
        print("UPLOAD PDF ERROR:", str(e))
        raise HTTPException(
            status_code=500,
            detail=str(e)
        )

    finally:
        # File cleanup inside safely gated finally block to prevent OS locks
        if temp_path and os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except Exception as cleanup_err:
                print("Temp file cleanup error:", cleanup_err)


# -----------------------------------------------------
# URL UPLOAD
# -----------------------------------------------------

@app.post("/api/upload-url")
async def upload_url(payload: UrlPayload):
    try:
        session_id = str(uuid.uuid4())
        session_path = os.path.join(PERSIST_DIR, session_id)

        # Scrape and load HTML document from URL
        loader = WebBaseLoader(web_paths=[payload.url])
        documents = loader.load()

        # Chunk and sanitize webpage text
        docs = split_docs(documents)

        if not docs:
            raise Exception("Website contains no readable text.")

        # Compute embeddings and save FAISS index locally
        embeddings, _ = get_embeddings_and_llm()
        vectorstore = FAISS.from_documents(docs, embeddings)
        vectorstore.save_local(session_path)

        return {
            "success": True,
            "status": "success",
            "session_id": session_id,
            "message": "Website processed successfully"
        }

    except Exception as e:
        print("URL UPLOAD ERROR:", str(e))
        raise HTTPException(
            status_code=500,
            detail=str(e)
        )


# -----------------------------------------------------
# RAG CHAT
# -----------------------------------------------------

@app.post("/api/chat")
async def chat(payload: ChatPayload):
    try:
        session_path = os.path.join(PERSIST_DIR, payload.session_id)

        if not os.path.exists(session_path):
            raise HTTPException(
                status_code=404,
                detail="Session not found or expired. Please upload data again."
            )

        # Load local FAISS vector index
        embeddings, llm = get_embeddings_and_llm()
        vectorstore = FAISS.load_local(
            session_path,
            embeddings,
            allow_dangerous_deserialization=True,
        )

        retriever = vectorstore.as_retriever(
            search_kwargs={"k": 5}
        )

        # System and Human instructions for RAG Chain
        prompt = ChatPromptTemplate.from_template(
            """You are an intelligent assistant. Use the following pieces of retrieved context to answer the user's question.
If you don't know the answer, just say that you don't know based on the context.
Use three sentences maximum and keep the answer concise.

Context:
{context}

Question:
{input}
"""
        )

        def format_docs(docs):
            return "\n\n".join(doc.page_content for doc in docs)

        # Execute langchain pipeline
        rag_chain = (
            {"context": retriever | format_docs, "input": RunnablePassthrough()}
            | prompt
            | llm
            | StrOutputParser()
        )

        response = rag_chain.invoke(payload.message)

        return {
            "success": True,
            "status": "success",
            "answer": response
        }

    except Exception as e:
        print("CHAT ERROR:", str(e))
        raise HTTPException(
            status_code=500,
            detail=str(e)
        )


# =====================================================
# MAIN RUNNER
# =====================================================

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)

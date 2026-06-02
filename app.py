import os
import uuid
import tempfile
import sqlite3
import re
import csv
import io
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from langchain_community.document_loaders import PyPDFLoader, WebBaseLoader
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_google_genai import GoogleGenerativeAIEmbeddings, ChatGoogleGenerativeAI
from langchain_community.vectorstores import FAISS
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnablePassthrough
from langchain_core.output_parsers import StrOutputParser

# =====================================================
# APP SETUP
# =====================================================
app = FastAPI(title="Crag AI Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# =====================================================
# CONFIGURATION & KEY
# =====================================================
GEMINI_API_KEY = "YOUR_GOOGLE_GEMINI_API_KEY_HERE"
PERSIST_DIR = "faiss_sessions"
os.makedirs(PERSIST_DIR, exist_ok=True)

# =====================================================
# DATABASE SETUP (SQLite CRM Store)
# =====================================================
DB_PATH = "leads.db"

def init_db():
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS leads (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL,
            name TEXT NOT NULL,
            phone TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'New',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    conn.commit()
    conn.close()

init_db()

# In-memory dictionary to track conversational lead-capturing state by session_id
lead_capture_states = {}

# =====================================================
# PYDANTIC MODELS
# =====================================================
class UrlPayload(BaseModel):
    url: str

class ChatPayload(BaseModel):
    session_id: str
    message: str

class LeadStatusUpdate(BaseModel):
    status: str

# =====================================================
# CORE LLM INITIALIZATION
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
# DOCUMENT PROCESSING UTILS
# =====================================================
def split_docs(documents):
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=600,
        chunk_overlap=120,
    )
    docs = splitter.split_documents(documents)
    cleaned = []
    for doc in docs:
        text = doc.page_content.strip()
        if text:
            doc.page_content = text
            doc.metadata = {"source": str(doc.metadata.get("source", "unknown"))}
            cleaned.append(doc)
    return cleaned

def create_vector_store(docs, embeddings_model):
    texts = [doc.page_content for doc in docs]
    metadatas = [doc.metadata for doc in docs]
    
    try:
        computed_embeddings = [embeddings_model.embed_query(text) for text in texts]
        text_embeddings = list(zip(texts, computed_embeddings))
        
        vectorstore = FAISS.from_embeddings(
            text_embeddings=text_embeddings,
            embedding=embeddings_model,
            metadatas=metadatas
        )
        return vectorstore
    except Exception as e:
        if "429" in str(e) or "RESOURCE_EXHAUSTED" in str(e):
            raise HTTPException(
                status_code=429, 
                detail="The AI server is temporarily busy. Please wait a moment and try again."
            )
        raise e

# =====================================================
# ROUTES
# =====================================================
@app.get("/")
def home():
    return {"status": "online", "message": "Crag AI Backend Running"}

@app.post("/api/upload-pdf")
async def upload_pdf(file: UploadFile = File(...)):
    temp_path = None
    if not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDFs allowed")

    try:
        session_id = str(uuid.uuid4())
        session_path = os.path.join(PERSIST_DIR, session_id)

        with tempfile.NamedTemporaryFile(delete=False, suffix=".pdf") as tmp:
            content = await file.read()
            tmp.write(content)
            temp_path = tmp.name

        loader = PyPDFLoader(temp_path)
        documents = loader.load()

        if not documents:
            raise ValueError("Empty PDF file.")

        docs = split_docs(documents)
        embeddings, _ = get_embeddings_and_llm()
        
        vectorstore = create_vector_store(docs, embeddings)
        vectorstore.save_local(session_path)

        return {"success": True, "session_id": session_id}

    except HTTPException as he:
        raise he
    except Exception as e:
        print("PDF UPLOAD ERROR:", str(e))
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        if temp_path and os.path.exists(temp_path):
            os.remove(temp_path)

@app.post("/api/upload-url")
async def upload_url(payload: UrlPayload):
    try:
        session_id = str(uuid.uuid4())
        session_path = os.path.join(PERSIST_DIR, session_id)

        loader = WebBaseLoader(web_paths=[payload.url])
        documents = loader.load()
        
        docs = split_docs(documents)
        embeddings, _ = get_embeddings_and_llm()
        
        vectorstore = create_vector_store(docs, embeddings)
        vectorstore.save_local(session_path)

        return {"success": True, "session_id": session_id}

    except HTTPException as he:
        raise he
    except Exception as e:
        print("URL ERROR:", str(e))
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/chat")
async def chat(payload: ChatPayload):
    try:
        session_id = payload.session_id
        user_msg = payload.message.strip()
        user_msg_lower = user_msg.lower().rstrip("?.!")

        # 1. CHECK IF IN LEAD CAPTURING STATE
        state = lead_capture_states.get(session_id)
        if state:
            if state["state"] == "collecting_name":
                state["name"] = user_msg
                state["state"] = "collecting_phone"
                return {"answer": f"Thanks, **{user_msg}**! And what is the best phone number to reach you at?"}
            
            elif state["state"] == "collecting_phone":
                name = state["name"]
                phone = user_msg
                
                # Save lead persistently to SQLite
                conn = sqlite3.connect(DB_PATH)
                cursor = conn.cursor()
                cursor.execute(
                    "INSERT INTO leads (session_id, name, phone, status) VALUES (?, ?, ?, 'New')",
                    (session_id, name, phone)
                )
                conn.commit()
                conn.close()
                
                # Clear session lead tracking state
                lead_capture_states.pop(session_id, None)
                return {
                    "answer": f"Perfect! Thank you, **{name}**. I have saved your details in our CRM, and our team will get in touch with you at **{phone}** very soon!\n\nIs there anything else I can help you with?"
                }
            
            elif state["state"] == "collecting_name_only":
                name = user_msg
                phone = state["phone"]
                
                # Save lead persistently to SQLite
                conn = sqlite3.connect(DB_PATH)
                cursor = conn.cursor()
                cursor.execute(
                    "INSERT INTO leads (session_id, name, phone, status) VALUES (?, ?, ?, 'New')",
                    (session_id, name, phone)
                )
                conn.commit()
                conn.close()
                
                # Clear session lead tracking state
                lead_capture_states.pop(session_id, None)
                return {
                    "answer": f"Perfect! Thanks, **{name}**. I've successfully saved your contact details, and our team will get in touch with you at **{phone}** very soon.\n\nIs there anything else I can help you with?"
                }

        # 2. CHECK IF VISITOR TRIGGERS LEAD CAPTURE INTENT
        contact_keywords = ["call me", "contact me", "callback", "call back", "get in touch", "talk to a human", "speak to a human", "talk to someone", "speak to someone", "reach out"]
        is_contact_intent = any(keyword in user_msg_lower for keyword in contact_keywords)
        
        if is_contact_intent:
            # Phone regex matches common standard formats
            phone_pattern = r'\b(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b'
            phones = re.findall(phone_pattern, user_msg)
            
            # Name regex: e.g. "my name is John" or "I'm John"
            name_pattern = r'(?:my name is|i am|i\'m)\s+([A-Za-z]+)'
            names = re.findall(name_pattern, user_msg, re.IGNORECASE)
            
            extracted_phone = phones[0] if phones else None
            extracted_name = names[0] if names else None
            
            if extracted_phone and extracted_name:
                conn = sqlite3.connect(DB_PATH)
                cursor = conn.cursor()
                cursor.execute(
                    "INSERT INTO leads (session_id, name, phone, status) VALUES (?, ?, ?, 'New')",
                    (session_id, extracted_name, extracted_phone)
                )
                conn.commit()
                conn.close()
                return {
                    "answer": f"Got it! Thank you, **{extracted_name}**. I've recorded your phone number (**{extracted_phone}**) and saved it to our CRM. Our team will contact you shortly!\n\nIs there anything else I can help you with?"
                }
            elif extracted_name:
                lead_capture_states[session_id] = {
                    "state": "collecting_phone",
                    "name": extracted_name,
                    "phone": None
                }
                return {
                    "answer": f"I'd be happy to arrange a callback for you, **{extracted_name}**! What is the best phone number to reach you at?"
                }
            elif extracted_phone:
                lead_capture_states[session_id] = {
                    "state": "collecting_name_only",
                    "name": None,
                    "phone": extracted_phone
                }
                return {
                    "answer": f"Sure! I've noted down your phone number **{extracted_phone}**. May I please have your name so our team knows who to ask for?"
                }
            else:
                lead_capture_states[session_id] = {
                    "state": "collecting_name",
                    "name": None,
                    "phone": None
                }
                return {
                    "answer": "I would be glad to set up a callback for you! May I please have your name first?"
                }

        # 3. INTERCEPT SIMPLE GREETINGS BEFORE GOING TO THE DOCUMENT DATABASE
        greetings = ["hello", "hi", "hey", "greetings", "good morning", "good afternoon"]
        
        if user_msg_lower in greetings:
            return {"answer": "Hello! I am ready. Ask me anything about the document you uploaded, and I will summarize it for you."}

        # 4. RUN REGULAR RAG IF IT'S A VALID QUESTION
        session_path = os.path.join(PERSIST_DIR, session_id)

        if not os.path.exists(session_path):
            raise HTTPException(status_code=404, detail="Active session not found or session expired.")

        embeddings, llm = get_embeddings_and_llm()

        vectorstore = FAISS.load_local(
            session_path,
            embeddings,
            allow_dangerous_deserialization=True
        )

        retriever = vectorstore.as_retriever(search_kwargs={"k": 8})

        prompt = ChatPromptTemplate.from_template(
            """You are an expert document assistant chatbot. Your absolute objective is to answer the user's prompt using highly structured, organized, clean, and beautifully readable Markdown layouts.

            Formatting Instructions:
            - Provide clear main headers (### Topic Name) and secondary headers (#### Section Name).
            - Always use distinct bullet points (*) or ordered numbers (1.) to group facts logically.
            - Wrap code snippets cleanly inside code blocks (e.g., ```javascript ... ```).
            - Use bold formatting (**text**) to emphasize key items or subtopics.
            - Never output dense blocks of raw paragraph text or write a conversational chat introduction. Go directly to your structured breakdown.

            Context:
            {context}

            User Question:
            {input}

            Structured Response:"""
        )

        def format_docs(docs):
            return "\n\n".join(doc.page_content for doc in docs)

        rag_chain = (
            {"context": retriever | format_docs, "input": RunnablePassthrough()}
            | prompt
            | llm
            | StrOutputParser()
        )

        response = rag_chain.invoke(payload.message)
        return {"answer": response}

    except Exception as e:
        print("CHAT ROUTE EXCEPTION DETECTED:", str(e))
        if "429" in str(e) or "RESOURCE_EXHAUSTED" in str(e):
            return {
                "answer": "⚠️ **Rate Limit Reached**: The free tier quota for the Gemini API was temporarily exceeded. Please wait around 30-40 seconds before sending this question again so the API tier can reset safely!"
            }
        raise HTTPException(status_code=500, detail=f"Internal Server Error: {str(e)}")

# =====================================================
# LEADS & CRM ENDPOINTS
# =====================================================
@app.get("/api/leads")
def get_leads(status: str = None):
    try:
        conn = sqlite3.connect(DB_PATH)
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        if status and status != "All":
            cursor.execute("SELECT * FROM leads WHERE status = ? ORDER BY created_at DESC", (status,))
        else:
            cursor.execute("SELECT * FROM leads ORDER BY created_at DESC")
        rows = cursor.fetchall()
        conn.close()
        
        leads = []
        for r in rows:
            leads.append({
                "id": r["id"],
                "session_id": r["session_id"],
                "name": r["name"],
                "phone": r["phone"],
                "status": r["status"],
                "created_at": r["created_at"]
            })
        return leads
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.put("/api/leads/{lead_id}/status")
def update_lead_status(lead_id: int, payload: LeadStatusUpdate):
    try:
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        cursor.execute("UPDATE leads SET status = ? WHERE id = ?", (payload.status, lead_id))
        conn.commit()
        
        if cursor.rowcount == 0:
            conn.close()
            raise HTTPException(status_code=404, detail="Lead not found")
            
        conn.close()
        return {"success": True, "message": "Status updated successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.delete("/api/leads/{lead_id}")
def delete_lead(lead_id: int):
    try:
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        cursor.execute("DELETE FROM leads WHERE id = ?", (lead_id,))
        conn.commit()
        
        if cursor.rowcount == 0:
            conn.close()
            raise HTTPException(status_code=404, detail="Lead not found")
            
        conn.close()
        return {"success": True, "message": "Lead deleted successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/leads/export")
def export_leads():
    try:
        conn = sqlite3.connect(DB_PATH)
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        cursor.execute("SELECT id, name, phone, status, created_at FROM leads ORDER BY created_at DESC")
        rows = cursor.fetchall()
        conn.close()

        output = io.StringIO()
        writer = csv.writer(output)
        
        # Headers
        writer.writerow(["ID", "Name", "Phone Number", "Status", "Captured At"])
        
        for r in rows:
            writer.writerow([r["id"], r["name"], r["phone"], r["status"], r["created_at"]])
            
        output.seek(0)
        
        # Return as downloadable CSV attachment
        return StreamingResponse(
            io.BytesIO(output.getvalue().encode("utf-8")),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=leads_export.csv"}
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app:app", host="0.0.0.0", port=8000, reload=True)
import { useState, useRef, useEffect } from 'react'
import './App.css'

function App() {
  // Navigation State
  const [activeTab, setActiveTab] = useState('dashboard')
  
  // Build Chatbots Inner Panel Tab (Sources vs Appearance)
  const [buildSubTab, setBuildSubTab] = useState('sources')
  
  // Data Sources State
  const [uploadType, setUploadType] = useState('pdf')
  const [file, setFile] = useState(null)
  const [url, setUrl] = useState('')
  const [sessionId, setSessionId] = useState(null)
  const [activeSourceName, setActiveSourceName] = useState('')

  // Chat Playback State
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')

  // Chatbot Customizable Styles
  const [botName, setBotName] = useState('Crag AI Assistant')
  const [greetingMessage, setGreetingMessage] = useState('Hello! I am your lead capturing assistant. Ask me anything about the document you uploaded, or ask me to contact you!')
  const [primaryColor, setPrimaryColor] = useState('#8a2be2') // Cosmic Purple
  const [starterPrompts, setStarterPrompts] = useState([
    'Can you summarize the main findings of this document?',
    'I want someone to call me',
    'List the key takeaways'
  ])

  // CRM Leads & CRM State
  const [leads, setLeads] = useState([])
  const [leadFilter, setLeadFilter] = useState('All')
  const [leadSearch, setLeadSearch] = useState('')
  const [leadsLoading, setLeadsLoading] = useState(false)
  const [copiedKey, setCopiedKey] = useState(false)

  // UI Loaders & Notifications
  const [isLoading, setIsLoading] = useState(false)
  const [status, setStatus] = useState({ type: '', message: '' })
  const [copiedCode, setCopiedCode] = useState(false)

  const messagesEndRef = useRef(null)

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  useEffect(() => {
    scrollToBottom()
  }, [messages, isLoading])

  // Fetch Leads from Backend
  const fetchLeads = async () => {
    setLeadsLoading(true)
    try {
      const endpoint = `http://localhost:8000/api/leads${leadFilter !== 'All' ? `?status=${leadFilter}` : ''}`
      const res = await fetch(endpoint)
      if (res.ok) {
        const data = await res.json()
        setLeads(data)
      }
    } catch (err) {
      console.error("Error fetching CRM leads:", err)
    } finally {
      setLeadsLoading(false)
    }
  }

  // Fetch leads when tab is leads/dashboard or filter changes
  useEffect(() => {
    fetchLeads()
  }, [leadFilter, activeTab])

  // Update Lead Status
  const handleUpdateLeadStatus = async (leadId, newStatus) => {
    try {
      const res = await fetch(`http://localhost:8000/api/leads/${leadId}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus })
      })
      if (res.ok) {
        fetchLeads()
      }
    } catch (err) {
      console.error("Error updating lead status:", err)
    }
  }

  // Delete Lead
  const handleDeleteLead = async (leadId) => {
    if (!confirm("Are you sure you want to delete this lead from the CRM?")) return
    try {
      const res = await fetch(`http://localhost:8000/api/leads/${leadId}`, {
        method: 'DELETE'
      })
      if (res.ok) {
        fetchLeads()
      }
    } catch (err) {
      console.error("Error deleting lead:", err)
    }
  }

  // Export CSV
  const handleExportCSV = () => {
    window.open('http://localhost:8000/api/leads/export', '_blank')
  }

  // Standard Colors Options for Bot customizer
  const colorOptions = [
    '#8a2be2', // Cosmic Purple
    '#00c8ff', // Sky Cyan
    '#10b981', // Emerald Green
    '#ec4899', // Pink Fuchsia
    '#f59e0b', // Amber Gold
    '#ef4444'  // Rose Red
  ]

  // Dynamic Embed script template code representation
  const embedWidgetCode = `<!-- Crag AI Chat Widget -->
<script>
  window.CragAIBotConfig = {
    sessionId: "${sessionId || 'your-session-id-here'}",
    botName: "${botName}",
    primaryColor: "${primaryColor}",
    welcomeMessage: "${greetingMessage}"
  };
</script>
<script src="https://cdn.crag.ai/widget.js" async></script>
<!-- End Crag AI Chat Widget -->`

  const handleCopyCode = () => {
    navigator.clipboard.writeText(embedWidgetCode)
    setCopiedCode(true)
    setTimeout(() => setCopiedCode(false), 2000)
  }

  const handleCopyKey = () => {
    navigator.clipboard.writeText('crag_live_729x90a8bd287fe29b28')
    setCopiedKey(true)
    setTimeout(() => setCopiedKey(false), 2000)
  }

  const handleResetSimulator = () => {
    setMessages([])
    setStatus({ type: '', message: '' })
  }

  const handleUpload = async () => {
    setIsLoading(true)
    setStatus({ type: '', message: '' })
    setSessionId(null)
    setMessages([])

    try {
      if (uploadType === 'pdf') {
        if (!file) {
          throw new Error('Please select a PDF document file to continue.')
        }
        const formData = new FormData()
        formData.append('file', file)

        const res = await fetch('http://localhost:8000/api/upload-pdf', {
          method: 'POST',
          body: formData,
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.detail || 'Upload failed')

        setSessionId(data.session_id)
        setActiveSourceName(file.name)
        setStatus({ type: 'success', message: 'PDF document analyzed and processed! Your chatbot is trained.' })

      } else {
        if (!url) {
          throw new Error('Please specify a valid website URL.')
        }
        const res = await fetch('http://localhost:8000/api/upload-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url })
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.detail || 'Website scraping failed')

        setSessionId(data.session_id)
        const displayUrl = url.replace(/https?:\/\/(www\.)?/, '')
        setActiveSourceName(displayUrl)
        setStatus({ type: 'success', message: 'Website scraped and processed! Your chatbot is trained.' })
      }
    } catch (error) {
      setStatus({ type: 'error', message: error.message })
    } finally {
      setIsLoading(false)
    }
  }

  const executeChatMessage = async (userMsg) => {
    if (isLoading || !sessionId) return

    setMessages(prev => [...prev, { role: 'user', content: userMsg }])
    setIsLoading(true)

    try {
      const res = await fetch('http://localhost:8000/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: sessionId,
          message: userMsg
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Failed to connect to the AI model')

      setMessages(prev => [...prev, { role: 'assistant', content: data.answer }])
      
      // Auto-fetch leads in CRM and dashboard in case the chat captured a new lead!
      setTimeout(fetchLeads, 1000)
    } catch (error) {
      setMessages(prev => [...prev, { role: 'assistant', content: `⚠️ **Error encountered**: ${error.message}` }])
    } finally {
      setIsLoading(false)
    }
  }

  const handleChatSubmit = (e) => {
    e.preventDefault()
    if (!input.trim()) return
    const userMsg = input.trim()
    setInput('')
    executeChatMessage(userMsg)
  }

  // Custom client-side Markdown rendering structure
  const parseMarkdownResponse = (text) => {
    if (!text) return ''
    
    let parsed = text.replace(/^### (.*?)$/gm, '<h3>$1</h3>')
    parsed = parsed.replace(/^#### (.*?)$/gm, '<h4>$1</h4>')
    parsed = parsed.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    parsed = parsed.replace(/`(.*?)`/g, '<code>$1</code>')
    parsed = parsed.replace(/^\* (.*?)$/gm, '<li>$1</li>')
    parsed = parsed.replace(/^- (.*?)$/gm, '<li>$1</li>')
    parsed = parsed.replace(/(<li>.*?<\/li>)+/g, '<ul>$&</ul>')
    
    const blocks = parsed.split('\n\n')
    const formattedBlocks = blocks.map(block => {
      const trimmed = block.trim()
      if (trimmed.startsWith('<h') || trimmed.startsWith('<ul') || trimmed.startsWith('<pre')) {
        return trimmed
      }
      return `<p>${trimmed.replace(/\n/g, '<br />')}</p>`
    })
    
    return (
      <div 
        className="rag-response-content"
        dangerouslySetInnerHTML={{ __html: formattedBlocks.join('') }}
      />
    )
  }

  // Filtered Leads list based on Search query
  const filteredLeads = leads.filter(l => 
    l.name.toLowerCase().includes(leadSearch.toLowerCase()) || 
    l.phone.includes(leadSearch)
  )

  return (
    <div className="dashboard-wrapper">
      {/* 1. PROFESSIONAL WIDE SIDEBAR */}
      <nav className="nav-sidebar">
        {/* Brand/Logo Section */}
        <div className="nav-brand-section">
          <div className="nav-brand-icon">C</div>
          <div className="nav-brand-text">
            <span>Crag AI</span>
            <span className="brand-badge">PRO</span>
          </div>
        </div>

        {/* Navigation Tab Links */}
        <div className="nav-menu-container">
          <div className="menu-group">
            <span className="menu-group-header">Core Overview</span>
            <button 
              className={`menu-item-btn ${activeTab === 'dashboard' ? 'active' : ''}`}
              onClick={() => setActiveTab('dashboard')}
            >
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v4a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v4a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
              </svg>
              Dashboard
            </button>
            <button 
              className={`menu-item-btn ${activeTab === 'build' ? 'active' : ''}`}
              onClick={() => setActiveTab('build')}
            >
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
              </svg>
              Build Chatbots
            </button>
            <button 
              className={`menu-item-btn ${activeTab === 'documents' ? 'active' : ''}`}
              onClick={() => setActiveTab('documents')}
            >
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
              </svg>
              Documents
            </button>
            <button 
              className={`menu-item-btn ${activeTab === 'keys' ? 'active' : ''}`}
              onClick={() => setActiveTab('keys')}
            >
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 7a2 2 0 012 2m0 0a2 2 0 01-2 2m2-2h3m-3 4H9a3 3 0 11-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
              Widget Keys
            </button>
          </div>

          <div className="menu-group">
            <span className="menu-group-header">Engage</span>
            <button 
              className={`menu-item-btn ${activeTab === 'leads' ? 'active' : ''}`}
              onClick={() => setActiveTab('leads')}
            >
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
              Leads & CRM
              {leads.length > 0 && <span className="leads-badge-count">{leads.length}</span>}
            </button>
            <button 
              className={`menu-item-btn ${activeTab === 'insights' ? 'active' : ''}`}
              onClick={() => setActiveTab('insights')}
            >
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
              </svg>
              Insights
            </button>
            <button 
              className={`menu-item-btn ${activeTab === 'logs' ? 'active' : ''}`}
              onClick={() => setActiveTab('logs')}
            >
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
              Chat Logs
            </button>
          </div>

          <div className="menu-group">
            <span className="menu-group-header">System</span>
            <button 
              className={`menu-item-btn ${activeTab === 'account' ? 'active' : ''}`}
              onClick={() => setActiveTab('account')}
            >
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
              Account
            </button>
            <button 
              className={`menu-item-btn ${activeTab === 'settings' ? 'active' : ''}`}
              onClick={() => setActiveTab('settings')}
            >
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              Settings
            </button>
          </div>
        </div>

        {/* BOTTOM USER PROFILE BADGE SECTION */}
        <div className="sidebar-profile-card">
          <div className="profile-avatar-circle">M</div>
          <div className="profile-details">
            <span className="profile-username">melodyminds22</span>
            <span className="profile-plan-badge">FREE</span>
          </div>
          <button className="profile-logout-btn" title="View Profile">
            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>
      </nav>

      {/* 2. DYNAMIC WORKSPACE CONTENT PANEL */}
      <div className="control-panel">
        
        {/* ==================== TAB 1: DASHBOARD ==================== */}
        {activeTab === 'dashboard' && (
          <div className="panel-section">
            <div className="panel-header">
              <h2>Crag AI Overview</h2>
              <p>Performance metrics, lead summaries, and assistant statuses.</p>
            </div>

            <div className="analytics-grid">
              <div className="analytics-stat-card">
                <div className="val">{leads.length}</div>
                <div className="lbl">Captured Leads</div>
              </div>
              <div className="analytics-stat-card">
                <div className="val">{sessionId ? '1 Active' : '0 Active'}</div>
                <div className="lbl">Trained Chatbots</div>
              </div>
              <div className="analytics-stat-card">
                <div className="val">1.2s</div>
                <div className="lbl">Avg Response Time</div>
              </div>
              <div className="analytics-stat-card">
                <div className="val">Gemini 2.5</div>
                <div className="lbl">Core Engine</div>
              </div>
            </div>

            {/* Quick Actions Card */}
            <div className="section-card">
              <h3>⚡ Quick Launch Checklist</h3>
              <ul className="quick-checklist">
                <li className={sessionId ? 'checked' : ''}>
                  <span>1. Feed Knowledge Source (PDF or URL)</span>
                  {sessionId ? <span className="status-indicator-dot success" /> : <button className="badge-action-btn" onClick={() => setActiveTab('build')}>Do it</button>}
                </li>
                <li className="checked">
                  <span>2. Tailor Custom Assistant Styles</span>
                  <span className="status-indicator-dot success" />
                </li>
                <li>
                  <span>3. Embed Crag Widget onto Website</span>
                  <button className="badge-action-btn" onClick={() => setActiveTab('keys')}>Get Code</button>
                </li>
                <li className={leads.length > 0 ? 'checked' : ''}>
                  <span>4. Automate Conversational Lead Capture</span>
                  {leads.length > 0 ? <span className="status-indicator-dot success" /> : <span className="lbl-pending">Waiting for "call me" trigger...</span>}
                </li>
              </ul>
            </div>

            {/* Recent Leads Preview */}
            <div className="section-card">
              <h3>📋 Recent Leads</h3>
              {leads.length === 0 ? (
                <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>No leads captured yet. Type "contact me" in the simulator to test!</p>
              ) : (
                <div className="recent-leads-list">
                  {leads.slice(0, 3).map((lead) => (
                    <div key={lead.id} className="recent-lead-item">
                      <div className="lead-meta">
                        <strong>{lead.name}</strong>
                        <span>{lead.phone}</span>
                      </div>
                      <span className={`status-pill-badge ${lead.status.toLowerCase().replace(' ', '-')}`}>
                        {lead.status}
                      </span>
                    </div>
                  ))}
                  <button className="btn-secondary" style={{ marginTop: '8px' }} onClick={() => setActiveTab('leads')}>
                    Open CRM Workspace →
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ==================== TAB 2: BUILD CHATBOTS ==================== */}
        {activeTab === 'build' && (
          <div className="panel-section">
            <div className="panel-header">
              <h2>Chatbot Builder</h2>
              <p>Configure knowledge databases and assistant branding.</p>
            </div>

            {/* Slider/Segmented for Build area */}
            <div className="segmented-control" style={{ marginBottom: '8px' }}>
              <button 
                className={`subtab-toggle-btn ${buildSubTab === 'sources' ? 'active' : ''}`}
                onClick={() => setBuildSubTab('sources')}
              >
                📁 Knowledge Sources
              </button>
              <button 
                className={`subtab-toggle-btn ${buildSubTab === 'appearance' ? 'active' : ''}`}
                onClick={() => setBuildSubTab('appearance')}
              >
                🎨 Branding Customizer
              </button>
            </div>

            {buildSubTab === 'sources' ? (
              <div className="panel-section" style={{ gap: '16px' }}>
                <div className="section-card">
                  <h3>Select Input Type</h3>
                  <div className="segmented-control">
                    <label className={uploadType === 'pdf' ? 'active' : ''}>
                      <input 
                        type="radio" 
                        value="pdf" 
                        checked={uploadType === 'pdf'} 
                        onChange={() => setUploadType('pdf')} 
                      />
                      📁 PDF Document
                    </label>
                    <label className={uploadType === 'url' ? 'active' : ''}>
                      <input 
                        type="radio" 
                        value="url" 
                        checked={uploadType === 'url'} 
                        onChange={() => setUploadType('url')} 
                      />
                      🌐 Web Page URL
                    </label>
                  </div>

                  {uploadType === 'pdf' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                      <label className="file-upload-dropzone">
                        <svg fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                        </svg>
                        <span>Click here to select a PDF manual</span>
                        <input 
                          type="file" 
                          accept=".pdf" 
                          style={{ display: 'none' }} 
                          onChange={(e) => setFile(e.target.files[0])} 
                        />
                      </label>
                      
                      {file && (
                        <div className="file-name-badge">
                          <span>📄 {file.name}</span>
                          <button onClick={() => setFile(null)} title="Clear selection">✕</button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <span className="form-label-small">Crawling Address</span>
                      <input 
                        type="text" 
                        className="input-text-glowing" 
                        placeholder="https://example.com/documentation" 
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                      />
                    </div>
                  )}
                </div>

                <button 
                  className="btn-glowing"
                  disabled={isLoading || (uploadType === 'pdf' ? !file : !url)}
                  onClick={handleUpload}
                >
                  {isLoading ? 'Splitting & Training Model...' : 'Train Chatbot Now'}
                </button>

                {isLoading && !sessionId && (
                  <div className="spinner-container">
                    <div className="spinner"></div>
                    <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Learning details... this takes a moment.</span>
                  </div>
                )}

                {status.message && (
                  <div className={`status-pill ${status.type === 'error' ? 'error' : 'success'}`}>
                    {status.type === 'error' ? '⚠️' : '✅'}
                    <span>{status.message}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="panel-section" style={{ gap: '16px' }}>
                <div className="section-card">
                  <h3>Identity Config</h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <span className="form-label-small">Chatbot Display Name</span>
                    <input 
                      type="text" 
                      className="input-text-glowing" 
                      value={botName}
                      onChange={(e) => setBotName(e.target.value)}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <span className="form-label-small">Welcome / Greeting Text</span>
                    <textarea 
                      className="input-text-glowing"
                      style={{ minHeight: '80px', resize: 'vertical', fontFamily: 'inherit' }}
                      value={greetingMessage}
                      onChange={(e) => setGreetingMessage(e.target.value)}
                    />
                  </div>
                </div>

                <div className="section-card">
                  <h3>Accent Colors</h3>
                  <div className="color-picker-grid">
                    {colorOptions.map((c) => (
                      <div 
                        key={c}
                        className={`color-puck ${primaryColor === c ? 'active' : ''}`}
                        style={{ backgroundColor: c }}
                        onClick={() => setPrimaryColor(c)}
                      />
                    ))}
                  </div>
                </div>

                <div className="section-card">
                  <h3>Suggested Starters</h3>
                  <span className="form-label-small" style={{ marginBottom: '4px' }}>Simulator Test Prompts</span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {starterPrompts.map((prompt, idx) => (
                      <input 
                        key={idx}
                        type="text" 
                        className="input-text-glowing"
                        style={{ fontSize: '0.8rem', padding: '10px' }}
                        value={prompt}
                        onChange={(e) => {
                          const updated = [...starterPrompts]
                          updated[idx] = e.target.value
                          setStarterPrompts(updated)
                        }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 3: DOCUMENTS ==================== */}
        {activeTab === 'documents' && (
          <div className="panel-section">
            <div className="panel-header">
              <h2>Documents Center</h2>
              <p>Manage raw vectorized directories and scraped data models.</p>
            </div>

            <div className="section-card">
              <h3>Trained Vector Sources</h3>
              {activeSourceName ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div className="trained-doc-card">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '1.4rem' }}>📄</span>
                      <div style={{ display: 'flex', flexDirection: 'column' }}>
                        <strong>{activeSourceName}</strong>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Status: Active / Vectorized</span>
                      </div>
                    </div>
                    <button className="delete-trash-btn" onClick={() => {
                      setSessionId(null)
                      setActiveSourceName('')
                    }} title="Delete Document">✕</button>
                  </div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-dimmed)' }}>Session ID: {sessionId}</span>
                </div>
              ) : (
                <div className="empty-inner-state">
                  <span>📂</span>
                  <p>No trained documents found.</p>
                  <button className="btn-secondary" onClick={() => setActiveTab('build')}>Upload File</button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ==================== TAB 4: WIDGET KEYS ==================== */}
        {activeTab === 'keys' && (
          <div className="panel-section">
            <div className="panel-header">
              <h2>Widget Integration</h2>
              <p>Embed this chatbot onto any site using keys or inline code.</p>
            </div>

            <div className="section-card">
              <h3>Active API / Widget Key</h3>
              <div className="key-display-row">
                <code className="api-key-code">crag_live_729x90a8bd287fe29b28</code>
                <button className="btn-small-action" onClick={handleCopyKey}>
                  {copiedKey ? '✓ Copied' : 'Copy'}
                </button>
              </div>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Use this key for headless integrations and custom API connectors.</p>
            </div>

            <div className="section-card">
              <h3>Copy HTML Script Embed</h3>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: '1.4' }}>
                Paste this script code into your index.html file before the closing &lt;/body&gt; tag:
              </p>
              
              <div className="code-block-container">
                <button className="btn-copy-overlay" onClick={handleCopyCode}>
                  {copiedCode ? '✓ Copied!' : 'Copy Code'}
                </button>
                <pre>
                  <code>{embedWidgetCode}</code>
                </pre>
              </div>
            </div>
          </div>
        )}

        {/* ==================== TAB 5: LEADS & CRM ==================== */}
        {activeTab === 'leads' && (
          <div className="panel-section">
            <div className="panel-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <h2>Leads & CRM</h2>
                <p><strong>{leads.length}</strong> total leads captured from your chatbots.</p>
              </div>
              <button 
                className="btn-glowing" 
                style={{ width: 'auto', padding: '10px 16px', fontSize: '0.85rem' }}
                onClick={handleExportCSV}
              >
                📥 Export CSV
              </button>
            </div>

            {/* Filtering Tabs & Search Bar */}
            <div className="crm-filtering-bar">
              <div className="crm-status-tabs">
                {['All', 'New', 'In Progress', 'Contacted'].map((status) => (
                  <button 
                    key={status} 
                    className={`crm-filter-btn ${leadFilter === status ? 'active' : ''}`}
                    onClick={() => setLeadFilter(status)}
                  >
                    {status}
                  </button>
                ))}
              </div>
              <input 
                type="text" 
                className="input-text-glowing"
                placeholder="🔍 Search name or number..."
                style={{ padding: '8px 12px', fontSize: '0.82rem', maxWidth: '180px' }}
                value={leadSearch}
                onChange={(e) => setLeadSearch(e.target.value)}
              />
            </div>

            {/* CRM List Table */}
            <div className="section-card" style={{ padding: '0px', overflow: 'hidden' }}>
              {leadsLoading ? (
                <div style={{ padding: '40px', textAlignment: 'center' }}>
                  <div className="spinner" style={{ margin: '0 auto' }}></div>
                </div>
              ) : filteredLeads.length === 0 ? (
                <div className="crm-empty-state">
                  <div className="crm-empty-icon">👥</div>
                  <h3>No leads yet</h3>
                  <p>When visitors type "call me", "contact me", or similar — your chatbot will collect their name and phone and they'll appear here.</p>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table className="crm-table">
                    <thead>
                      <tr>
                        <th>Visitor Details</th>
                        <th>Status</th>
                        <th>Captured At</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLeads.map((lead) => (
                        <tr key={lead.id}>
                          <td>
                            <div className="crm-lead-user-info">
                              <span className="lead-user-name">{lead.name}</span>
                              <span className="lead-user-phone">📞 {lead.phone}</span>
                            </div>
                          </td>
                          <td>
                            <select 
                              className={`crm-status-select ${lead.status.toLowerCase().replace(' ', '-')}`}
                              value={lead.status}
                              onChange={(e) => handleUpdateLeadStatus(lead.id, e.target.value)}
                            >
                              <option value="New">🟢 New</option>
                              <option value="In Progress">🟡 In Progress</option>
                              <option value="Contacted">🔵 Contacted</option>
                            </select>
                          </td>
                          <td>
                            <span className="crm-lead-date">
                              {new Date(lead.created_at).toLocaleString([], {month: 'short', day: 'numeric', hour: '2-digit', minute:'2-digit'})}
                            </span>
                          </td>
                          <td>
                            <button className="crm-delete-btn" onClick={() => handleDeleteLead(lead.id)} title="Delete Lead">
                              🗑️
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ==================== TAB 6: INSIGHTS ==================== */}
        {activeTab === 'insights' && (
          <div className="panel-section">
            <div className="panel-header">
              <h2>Insights & Analytics</h2>
              <p>Overview of conversation topics and lead trends.</p>
            </div>

            <div className="section-card">
              <h3>📈 Conversational Funnel</h3>
              <div className="mock-chart-container">
                <div className="mock-bar-row">
                  <span className="lbl">Total Chat Sessions</span>
                  <div className="bar-track"><div className="bar-fill" style={{ width: '100%' }} /></div>
                  <span className="val">14</span>
                </div>
                <div className="mock-bar-row">
                  <span className="lbl">Help Queries Answered</span>
                  <div className="bar-track"><div className="bar-fill" style={{ width: '75%', background: '#bf8eff' }} /></div>
                  <span className="val">11</span>
                </div>
                <div className="mock-bar-row">
                  <span className="lbl">Leads CRM Conversions</span>
                  <div className="bar-track"><div className="bar-fill" style={{ width: '32%', background: '#10b981' }} /></div>
                  <span className="val">{leads.length}</span>
                </div>
              </div>
            </div>

            <div className="section-card">
              <h3>🔥 Top Query Intents</h3>
              <div className="intent-list">
                <div className="intent-item"><span>1. Document summary help</span><strong>65%</strong></div>
                <div className="intent-item"><span>2. Callback requests</span><strong>20%</strong></div>
                <div className="intent-item"><span>3. System limits checks</span><strong>15%</strong></div>
              </div>
            </div>
          </div>
        )}

        {/* ==================== TAB 7: CHAT LOGS ==================== */}
        {activeTab === 'logs' && (
          <div className="panel-section">
            <div className="panel-header">
              <h2>Historical Chat Logs</h2>
              <p>Inspect active visitor chats and responses.</p>
            </div>

            <div className="section-card">
              <h3>Trained Dialogue Transcripts</h3>
              {messages.length === 0 ? (
                <div className="empty-inner-state">
                  <span>💬</span>
                  <p>No chat logs recorded yet. Initiate a chat in the simulator sandbox!</p>
                </div>
              ) : (
                <div className="transcripts-log-list">
                  {messages.map((msg, index) => (
                    <div key={index} className={`transcript-log-item ${msg.role}`}>
                      <span className="speaker-role">{msg.role === 'user' ? 'Visitor' : botName}:</span>
                      <p className="speaker-msg">{msg.content.slice(0, 140)}{msg.content.length > 140 ? '...' : ''}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ==================== TAB 8: ACCOUNT ==================== */}
        {activeTab === 'account' && (
          <div className="panel-section">
            <div className="panel-header">
              <h2>Account Workspace</h2>
              <p>Manage subscription, profile details, and active quotas.</p>
            </div>

            <div className="section-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '8px' }}>
                <div className="profile-large-avatar">M</div>
                <div>
                  <h3 style={{ margin: 0 }}>melodyminds22</h3>
                  <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>melodyminds22@gmail.com</span>
                </div>
              </div>
            </div>

            <div className="section-card">
              <h3>Current Subscription Plan</h3>
              <div className="plan-summary-box">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>FREE PLAN</strong>
                  <span className="free-plan-badge-large">FREE</span>
                </div>
                <ul className="plan-quotas-list" style={{ marginTop: '12px', listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.85rem' }}>
                  <li>🔄 Chatbot active limit: <strong>1 / 1</strong></li>
                  <li>📄 PDF manuals upload: <strong>{activeSourceName ? '1' : '0'} / 5</strong></li>
                  <li>💬 Monthly API queries quota: <strong>{messages.length} / 50</strong></li>
                </ul>
                <button className="btn-glowing" style={{ marginTop: '16px' }} onClick={() => alert("Upgrading is currently locked for demonstration purposes!")}>
                  🚀 Upgrade to PRO TIER ($29/mo)
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== TAB 9: SETTINGS ==================== */}
        {activeTab === 'settings' && (
          <div className="panel-section">
            <div className="panel-header">
              <h2>System Settings</h2>
              <p>Manage LLM versions, debug utilities, and custom layouts.</p>
            </div>

            <div className="section-card">
              <h3>AI Engine Model Selection</h3>
              <select className="input-text-glowing" style={{ background: 'rgba(6,7,12,0.6)', cursor: 'pointer' }}>
                <option value="gemini-2.5-flash">Gemini 2.5 Flash (Default)</option>
                <option value="gemini-2.5-pro" disabled>Gemini 2.5 Pro (PRO upgrade)</option>
                <option value="claude-3.5-sonnet" disabled>Claude 3.5 Sonnet (PRO upgrade)</option>
              </select>
            </div>

            <div className="section-card">
              <h3>Sandbox Parameters</h3>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.9rem' }}>
                <span>Temperature (Creativity)</span>
                <strong>0.3</strong>
              </div>
              <input type="range" min="0" max="1" step="0.1" value="0.3" readOnly style={{ width: '100%', accentColor: 'hsl(var(--border-glow))', marginTop: '4px' }} />
            </div>

            <button 
              className="btn-secondary" 
              style={{ borderColor: '#ef4444', color: '#ef4444', marginTop: '10px' }}
              onClick={async () => {
                if (confirm("Reset CRM? This will delete all SQLite captured leads!")) {
                  // Iteratively delete all leads
                  for (let lead of leads) {
                    await fetch(`http://localhost:8000/api/leads/${lead.id}`, { method: 'DELETE' })
                  }
                  fetchLeads()
                  alert("CRM Reset successfully completed.")
                }
              }}
            >
              ⚠️ Purge CRM Leads Database
            </button>
          </div>
        )}
      </div>

      {/* 3. SIMULATOR CHAT PLAYGROUND */}
      <div className="sandbox-area">
        <div className="chatbot-simulator-frame glass-panel">
          
          {/* Simulator Header */}
          <div className="sim-header">
            <div className="sim-bot-profile">
              <div className="sim-avatar-circle" style={{ backgroundColor: primaryColor }}>
                {botName.slice(0, 2).toUpperCase()}
                <div className="active-pulse-dot" />
              </div>
              <div className="sim-bot-details">
                <h4>{botName}</h4>
                <span>Active Chatbot Simulator</span>
              </div>
            </div>
            
            <button 
              className="simulator-reset-btn" 
              onClick={handleResetSimulator}
              title="Reset Chat History"
            >
              <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </button>
          </div>

          {/* Simulator Chat Body */}
          <div className="sim-chat-body">
            {messages.length === 0 && (
              <div className="empty-sandbox-welcome">
                <div className="empty-welcome-icon" style={{ color: primaryColor }}>✨</div>
                <h3>Chat with {botName}</h3>
                <p>
                  {sessionId 
                    ? greetingMessage 
                    : 'To begin testing this chatbot, upload a PDF document or a webpage URL on the sources panel on the left.'}
                </p>
                
                {/* Clicking Starter Prompts */}
                {sessionId && (
                  <div className="starter-prompts-tray">
                    {starterPrompts.map((prompt, idx) => (
                      prompt.trim() && (
                        <button 
                          key={idx}
                          className="starter-prompt-pill"
                          onClick={() => executeChatMessage(prompt)}
                        >
                          ⚡ {prompt}
                        </button>
                      )
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Render Chat Messages bubble list */}
            {messages.map((msg, i) => (
              <div key={i} className={`bubble-layout ${msg.role}`}>
                <div 
                  className="bubble-avatar" 
                  style={{ backgroundColor: msg.role === 'user' ? '#3b82f6' : primaryColor }}
                >
                  {msg.role === 'user' ? 'U' : botName.slice(0, 2).toUpperCase()}
                </div>
                <div 
                  className="bubble-content-card"
                  style={msg.role === 'user' ? { backgroundColor: primaryColor } : {}}
                >
                  {msg.role === 'user' ? msg.content : parseMarkdownResponse(msg.content)}
                </div>
              </div>
            ))}

            {/* Typing Loader inside Sandbox */}
            {isLoading && sessionId && (
              <div className="bubble-layout assistant">
                <div className="bubble-avatar" style={{ backgroundColor: primaryColor }}>
                  {botName.slice(0, 2).toUpperCase()}
                </div>
                <div className="bubble-content-card">
                  <div className="bubble-typing-pills">
                    <span></span><span></span><span></span>
                  </div>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Simulator Chat Input */}
          <div className="sim-chat-input-area">
            <form className="sim-input-row" onSubmit={handleChatSubmit}>
              <input 
                type="text" 
                placeholder={sessionId ? "Ask your document a question or type 'call me'..." : "Analyze documentation to start chatting"}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={!sessionId || isLoading}
              />
              <button 
                type="submit" 
                style={{ backgroundColor: primaryColor }}
                disabled={!sessionId || isLoading || !input.trim()}
              >
                <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M14 5l7 7m0 0l-7 7m7-7H3" />
                </svg>
              </button>
            </form>
          </div>

        </div>
      </div>
    </div>
  )
}

export default App
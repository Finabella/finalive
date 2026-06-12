
  // ==================== AUTH SYSTEM ====================
  let currentUser = null;
  let usersDB = JSON.parse(localStorage.getItem('liveStreamUsers')) || [];
  
  function saveUsers() { localStorage.setItem('liveStreamUsers', JSON.stringify(usersDB)); }
  
  function registerUser(username, password, role) {
    if(usersDB.find(u => u.username === username)) return false;
    usersDB.push({ username, password, role });
    saveUsers();
    return true;
  }
  
  function loginUser(username, password) {
    const user = usersDB.find(u => u.username === username && u.password === password);
    if(user) {
      currentUser = { ...user };
      return true;
    }
    return false;
  }
  
  // ==================== GLOBAL STREAM STATE ====================
  let activeStream = false;
  let peerConnection = null;
  let localStreamObj = null;
  let chatMessagesArray = [];
  let onlineViewers = new Set();
  let globalBroadcasterActive = false;
  let globalOfferSDP = null;
  let currentBroadcasterName = null;
  
  // Helper functions
  function addSystemMessage(text) {
    chatMessagesArray.push({ sender: 'System', text, timestamp: new Date().toLocaleTimeString() });
    refreshChatUI();
  }
  
  function addUserMessage(sender, text) {
    if(!text.trim()) return;
    chatMessagesArray.push({ sender, text, timestamp: new Date().toLocaleTimeString() });
    refreshChatUI();
  }
  
  function refreshChatUI() {
    const container = document.getElementById('chatMessages');
    if(!container) return;
    container.innerHTML = '';
    if(chatMessagesArray.length === 0) {
      container.innerHTML = '<div class="message"><strong>🤖 System</strong><span> No messages yet. Start chatting!</span></div>';
    } else {
      chatMessagesArray.slice(-50).forEach(msg => {
        const div = document.createElement('div');
        div.className = 'message';
        div.innerHTML = `<strong>${escapeHtml(msg.sender)}</strong><span>${escapeHtml(msg.text)}</span><span style="font-size:0.7rem; margin-left:8px; color:#7e8caf;">${msg.timestamp}</span>`;
        container.appendChild(div);
      });
    }
    container.scrollTop = container.scrollHeight;
    const viewerCount = onlineViewers.size + (globalBroadcasterActive ? 1 : 0);
    document.getElementById('chatUserCount').innerHTML = `👥 ${viewerCount}`;
  }
  
  function escapeHtml(str) { 
    return String(str).replace(/[&<>]/g, function(m) {
      if(m === '&') return '&amp;';
      if(m === '<') return '&lt;';
      if(m === '>') return '&gt;';
      return m;
    });
  }
  
  // ==================== WEBRTC STREAMING ====================
  async function startBroadcast() {
    if(!currentUser) {
      alert('Please login first');
      openAuthModal();
      return;
    }
    if(currentUser.role !== 'broadcaster') {
      alert('You need to be a Broadcaster to start streaming!\n\nTip: Register a new account with "Broadcaster" role, or logout and register again.');
      return;
    }
    if(activeStream) {
      addSystemMessage('Stream is already active');
      return;
    }
    
    try {
      addSystemMessage('🎥 Requesting camera and microphone access...');
      localStreamObj = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      
      const localVideo = document.getElementById('localVideo');
      localVideo.srcObject = localStreamObj;
      document.getElementById('localPreviewWrapper').classList.remove('hidden');
      
      const configuration = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
      peerConnection = new RTCPeerConnection(configuration);
      
      localStreamObj.getTracks().forEach(track => {
        peerConnection.addTrack(track, localStreamObj);
      });
      
      const offer = await peerConnection.createOffer();
      await peerConnection.setLocalDescription(offer);
      
      globalOfferSDP = offer;
      globalBroadcasterActive = true;
      currentBroadcasterName = currentUser.username;
      activeStream = true;
      
      document.getElementById('streamStatus').innerHTML = '<i class="fas fa-circle" style="color:#2ecc71; font-size:0.7rem;"></i> 🔴 LIVE - Broadcasting';
      addSystemMessage(`🎬 ${currentUser.username} is now LIVE!`);
      
      // Store answer callback for viewers
      window._handleViewerAnswer = async (answer) => {
        if(peerConnection && peerConnection.signalingState === 'have-local-offer') {
          await peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
        }
      };
      
      updateUI();
    } catch(err) {
      console.error('Stream error:', err);
      alert('Cannot access camera/microphone. Please check permissions.');
      addSystemMessage('❌ Failed to start broadcast: Camera/Mic access denied');
    }
  }
  
  async function stopBroadcast() {
    if(!activeStream) return;
    
    if(localStreamObj) {
      localStreamObj.getTracks().forEach(track => track.stop());
      localStreamObj = null;
    }
    if(peerConnection) {
      peerConnection.close();
      peerConnection = null;
    }
    
    activeStream = false;
    globalBroadcasterActive = false;
    globalOfferSDP = null;
    currentBroadcasterName = null;
    
    document.getElementById('localPreviewWrapper').classList.add('hidden');
    document.getElementById('streamStatus').innerHTML = '<i class="fas fa-circle" style="color:#6c757d; font-size:0.7rem;"></i> Offline';
    addSystemMessage(`📡 Broadcast has ended`);
    
    // Clear remote video for viewers
    const remoteVideo = document.getElementById('remoteVideo');
    if(remoteVideo.srcObject) {
      remoteVideo.srcObject = null;
    }
    
    updateUI();
  }
  
  async function connectAsViewer() {
    if(!currentUser || currentUser.role !== 'viewer') return;
    if(!globalBroadcasterActive || !globalOfferSDP) {
      if(!globalBroadcasterActive) {
        document.getElementById('streamStatus').innerHTML = '<i class="fas fa-circle" style="color:#ff9800;"></i> Waiting for broadcaster...';
      }
      return;
    }
    if(peerConnection) {
      // Already connected
      return;
    }
    
    try {
      const configuration = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
      peerConnection = new RTCPeerConnection(configuration);
      
      peerConnection.ontrack = (event) => {
        if(event.streams && event.streams[0]) {
          const remoteVideo = document.getElementById('remoteVideo');
          remoteVideo.srcObject = event.streams[0];
          activeStream = true;
          document.getElementById('streamStatus').innerHTML = '<i class="fas fa-circle" style="color:#2ecc71;"></i> Watching LIVE';
        }
      };
      
      await peerConnection.setRemoteDescription(new RTCSessionDescription(globalOfferSDP));
      const answer = await peerConnection.createAnswer();
      await peerConnection.setLocalDescription(answer);
      
      if(window._handleViewerAnswer) {
        window._handleViewerAnswer(answer);
      }
      
      activeStream = true;
      addSystemMessage(`👀 You are now watching ${currentBroadcasterName || 'the stream'}`);
    } catch(err) {
      console.error('Viewer connection error:', err);
    }
  }
  
  function sendMessage() {
    if(!currentUser) {
      alert('Please login to chat');
      openAuthModal();
      return;
    }
    const input = document.getElementById('chatInput');
    const text = input.value.trim();
    if(!text) return;
    addUserMessage(currentUser.username, text);
    input.value = '';
  }
  
  // ==================== UI UPDATES ====================
  function updateUI() {
    const authNav = document.getElementById('authNavSection');
    const userNav = document.getElementById('userNavSection');
    const navUsernameSpan = document.getElementById('navUsername');
    const startBtn = document.getElementById('startBroadcastBtn');
    const stopBtn = document.getElementById('stopBroadcastBtn');
    const streamInfoMsg = document.getElementById('streamInfoMsg');
    
    if(currentUser) {
      authNav.classList.add('hidden');
      userNav.classList.remove('hidden');
      const roleText = currentUser.role === 'broadcaster' ? '🎥 Broadcaster' : '👀 Viewer';
      navUsernameSpan.innerHTML = `${currentUser.username} <span class="broadcaster-badge" style="${currentUser.role === 'broadcaster' ? 'background:#e63946' : 'background:#3498db'}">${currentUser.role === 'broadcaster' ? 'LIVE' : 'Viewer'}</span>`;
      
      if(currentUser.role === 'broadcaster') {
        startBtn.disabled = false;
        stopBtn.disabled = false;
        streamInfoMsg.innerHTML = '🎬 You are a Broadcaster! Click "Start Live Stream" to go live. Viewers will see your stream instantly.';
      } else {
        startBtn.disabled = true;
        stopBtn.disabled = true;
        streamInfoMsg.innerHTML = '👁️ You are a Viewer. When a broadcaster goes live, you will automatically see their stream here!';
        // Auto-connect if stream is active
        if(globalBroadcasterActive && !activeStream) {
          connectAsViewer();
        }
      }
    } else {
      authNav.classList.remove('hidden');
      userNav.classList.add('hidden');
      startBtn.disabled = true;
      stopBtn.disabled = true;
      streamInfoMsg.innerHTML = '🔐 Please login to broadcast or watch streams. New users can register as Broadcaster or Viewer.';
    }
    
    // Update online users
    if(currentUser) {
      onlineViewers.clear();
      onlineViewers.add(currentUser.username);
      refreshChatUI();
    }
  }
  
  // ==================== AUTH MODAL ====================
  const modal = document.getElementById('authModal');
  let isLoginMode = true;
  
  function openAuthModal() { 
    modal.classList.add('active-modal'); 
    isLoginMode = true; 
    updateAuthModalUI();
    document.getElementById('authRole').style.display = 'block';
  }
  function closeAuthModal() { modal.classList.remove('active-modal'); }
  
  function updateAuthModalUI() {
    document.getElementById('authTitle').innerText = isLoginMode ? 'Login' : 'Register';
    document.getElementById('authSubmitBtn').innerText = isLoginMode ? 'Login' : 'Register';
    const roleSelect = document.getElementById('authRole');
    if(isLoginMode) {
      roleSelect.style.display = 'none';
    } else {
      roleSelect.style.display = 'block';
    }
    document.getElementById('switchAuthText').innerHTML = isLoginMode ? "Don't have an account? <span>Register</span>" : "Already have an account? <span>Login</span>";
  }
  
  document.getElementById('switchAuthText').addEventListener('click', () => { 
    isLoginMode = !isLoginMode; 
    updateAuthModalUI(); 
  });
  
  document.getElementById('authSubmitBtn').addEventListener('click', () => {
    const username = document.getElementById('authUsername').value.trim();
    const password = document.getElementById('authPassword').value.trim();
    const role = document.getElementById('authRole').value;
    
    if(!username || !password) { alert('Please fill all fields'); return; }
    
    if(isLoginMode) {
      if(loginUser(username, password)) {
        closeAuthModal();
        updateUI();
        addSystemMessage(`${username} joined the platform.`);
        document.getElementById('authUsername').value = '';
        document.getElementById('authPassword').value = '';
        // Auto-connect if broadcaster is live
        if(currentUser.role === 'viewer' && globalBroadcasterActive) {
          setTimeout(() => connectAsViewer(), 500);
        }
      } else {
        alert('Invalid credentials');
      }
    } else {
      if(registerUser(username, password, role)) {
        alert('Registration successful! Please login.');
        isLoginMode = true;
        updateAuthModalUI();
        document.getElementById('authUsername').value = username;
        document.getElementById('authPassword').value = '';
      } else {
        alert('Username already exists');
      }
    }
  });
  
  window.onclick = (e) => { if(e.target === modal) closeAuthModal(); };
  
  function logout() {
    if(activeStream && currentUser?.role === 'broadcaster') {
      stopBroadcast();
    }
    currentUser = null;
    if(peerConnection) {
      peerConnection.close();
      peerConnection = null;
    }
    document.getElementById('remoteVideo').srcObject = null;
    document.getElementById('localPreviewWrapper').classList.add('hidden');
    activeStream = false;
    globalBroadcasterActive = false;
    updateUI();
    navigateTo('home');
    addSystemMessage('You have been logged out.');
  }
  
  function navigateTo(page) {
    document.getElementById('homePage').classList.remove('active-page');
    document.getElementById('streamPage').classList.remove('active-page');
    if(page === 'home') document.getElementById('homePage').classList.add('active-page');
    else if(page === 'stream') document.getElementById('streamPage').classList.add('active-page');
  }
  
  function quickStartBroadcast() {
    if(currentUser && currentUser.role === 'broadcaster') {
      navigateTo('stream');
      setTimeout(() => startBroadcast(), 500);
    } else {
      alert('Please register as a Broadcaster first!\n\nClick Login/Register, then choose "Register as Broadcaster"');
      openAuthModal();
    }
  }
  
  // ==================== EVENT LISTENERS ====================
  document.getElementById('startBroadcastBtn').addEventListener('click', startBroadcast);
  document.getElementById('stopBroadcastBtn').addEventListener('click', stopBroadcast);
  document.getElementById('sendMsgBtn').addEventListener('click', sendMessage);
  document.getElementById('chatInput').addEventListener('keypress', (e) => { if(e.key === 'Enter') sendMessage(); });
  document.getElementById('navLogoutBtn').addEventListener('click', logout);
  document.getElementById('showLoginModalBtn').addEventListener('click', openAuthModal);
  
  // Auto viewer reconnect interval
  setInterval(() => {
    if(currentUser && currentUser.role === 'viewer' && globalBroadcasterActive && !activeStream && !peerConnection) {
      connectAsViewer();
    }
    if(currentUser) {
      onlineViewers.clear();
      onlineViewers.add(currentUser.username);
      refreshChatUI();
    }
  }, 2000);
  
  // Initial setup
  updateUI();
  navigateTo('home');

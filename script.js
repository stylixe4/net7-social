const $ = id => document.getElementById(id);
const on = (id, ev, fn) => $(id).addEventListener(ev, fn);
const fmtTime = (d, suffix = '') => new Date(d).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) + suffix;
const db = supabase.createClient('https://lbstoyvrjcegqqnzbsxu.supabase.co', 'sb_publishable_8PXo1ltx3yBF3FAL8gLOWg_bvuswHHw');
const DEFAULT_AVATAR = 'https://picsum.photos/id/1025/150/150';
let currentUser = null, currentProfile = null, chatSub = null, isRegister = false;

// สร้าง Titlebar และคุมปุ่มหน้าต่างด้วย Event Delegation
document.querySelectorAll('.win7-titlebar').forEach(bar => {
  bar.innerHTML = `<span class="win7-title">${bar.dataset.title}</span><div class="win7-controls">
    <button class="win-btn" data-act="theme" title="เปลี่ยนธีม">🌙</button>
    <button class="win-btn" data-act="min" title="หุบจอ">_</button>
    <button class="win-btn" data-act="max" title="เต็มจอ">□</button>
    <button class="win-btn close-btn" data-act="close" title="ปิด">✕</button></div>`;
});

document.addEventListener('click', e => {
  const act = e.target.dataset.act, win = e.target.closest('.win7-window');
  if (!act) return;
  if (act === 'theme') {
    const isDark = document.body.classList.toggle('dark-theme');
    document.querySelectorAll('[data-act="theme"]').forEach(b => b.innerText = isDark ? '☀️' : '🌙');
  } else if (act === 'min') win.classList.toggle('minimized');
  else if (act === 'max') { win.classList.toggle('maximized'); document.body.classList.toggle('fullscreen-mode'); }
  else if (act === 'close' && confirm('คุณต้องการปิดหน้าต่างนี้ใช่หรือไม่?')) win.style.display = 'none';
});

const showPage = activeId => ['auth-page', 'main-feed-page', 'profile-page'].forEach(id => $(id).style.display = id === activeId ? 'block' : 'none');

// Auth (รวม Login/Register ในฟอร์มเดียว)
on('btn-toggle-auth', 'click', () => {
  isRegister = !isRegister;
  $('auth-heading').innerText = isRegister ? 'Register Page' : 'Login Page';
  $('btn-toggle-auth').innerText = isRegister ? 'Back to Login' : 'Register';
  $('btn-auth-submit').innerText = isRegister ? 'Register' : 'Login';
  $('btn-auth-submit').className = `win7-btn ${isRegister ? 'win7-btn-green' : 'win7-btn-blue'}`;
});

on('auth-form', 'submit', async e => {
  e.preventDefault();
  const username = $('auth-user').value.trim(), email = `${username.toLowerCase()}@net7.local`, password = $('auth-pass').value;
  if (isRegister) {
    const { data, error } = await db.auth.signUp({ email, password });
    if (error) return alert('สมัครไม่สำเร็จ: ' + error.message);
    const { error: pErr } = await db.from('profiles').insert({ id: data.user.id, username, avatar_url: DEFAULT_AVATAR });
    if (pErr) return alert('สร้างโปรไฟล์ไม่สำเร็จ: ' + pErr.message);
    alert('สมัครสมาชิกสำเร็จ! กรุณาเข้าสู่ระบบ');
    $('auth-form').reset();
    $('btn-toggle-auth').click();
  } else {
    const { data, error } = await db.auth.signInWithPassword({ email, password });
    if (error) return alert('เข้าสู่ระบบไม่สำเร็จ: ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    currentUser = data.user;
    await Promise.all([loadUserProfile(), loadPosts(), loadChatHistory()]);
    subscribeRealtime();
    showPage('main-feed-page');
  }
});

on('btn-logout', 'click', async () => {
  await db.auth.signOut();
  if (chatSub) chatSub = db.removeChannel(chatSub) && null;
  currentUser = currentProfile = null;
  $('auth-form').reset();
  showPage('auth-page');
});

// Profile
on('btn-go-profile', 'click', () => showPage('profile-page'));
on('btn-discard-profile', 'click', () => {
  $('input-nickname').value = currentProfile.username;
  $('profile-preview-img').src = currentProfile.avatar_url;
  $('input-avatar').value = '';
  showPage('main-feed-page');
});
on('input-avatar', 'change', function() {
  if (!this.files?.[0]) return;
  const reader = new FileReader();
  reader.onload = e => $('profile-preview-img').src = e.target.result;
  reader.readAsDataURL(this.files[0]);
});

async function loadUserProfile() {
  const { data } = await db.from('profiles').select('*').eq('id', currentUser.id).single();
  if (!data) return;
  currentProfile = data;
  $('sidebar-username').innerText = $('profile-display-name').innerText = $('input-nickname').value = data.username;
  $('sidebar-avatar').src = $('profile-preview-img').src = data.avatar_url;
}

on('btn-save-profile', 'click', async () => {
  const username = $('input-nickname').value.trim();
  if (!username) return alert('กรุณากรอกชื่อผู้ใช้');
  let avatar_url = currentProfile.avatar_url;
  const file = $('input-avatar').files?.[0];
  if (file) {
    const fileName = `${currentUser.id}-${Date.now()}.${file.name.split('.').pop()}`;
    const { error } = await db.storage.from('avatars').upload(fileName, file);
    if (error) return alert('อัปโหลดรูปไม่สำเร็จ: ' + error.message);
    avatar_url = db.storage.from('avatars').getPublicUrl(fileName).data.publicUrl;
  }
  const { error } = await db.from('profiles').update({ username, avatar_url, updated_at: new Date() }).eq('id', currentUser.id);
  if (error) return alert('บันทึกไม่สำเร็จ (ชื่อนี้อาจมีคนใช้แล้ว): ' + error.message);
  $('input-avatar').value = '';
  await Promise.all([loadUserProfile(), loadPosts(), loadChatHistory()]);
  alert('บันทึกข้อมูลเรียบร้อย!');
  showPage('main-feed-page');
});

// Feed & Posts
on('post-input', 'input', () => $('char-count').innerText = `${$('post-input').value.length}/200`);
on('btn-refresh-feed', 'click', async function() {
  this.disabled = true; this.innerText = '⏳ Loading...';
  await loadPosts();
  this.innerText = '🔄 Refresh'; this.disabled = false;
});
on('btn-submit-post', 'click', async () => {
  const content = $('post-input').value.trim();
  if (!content) return;
  const { error } = await db.from('posts').insert({ user_id: currentUser.id, content });
  if (error) return alert('โพสต์ไม่สำเร็จ: ' + error.message);
  $('post-input').value = ''; $('char-count').innerText = '0/200';
  loadPosts();
});

async function loadPosts() {
  const { data, error } = await db.from('posts').select('*, profiles(username, avatar_url), post_reactions(user_id, reaction_type)').order('created_at', { ascending: true });
  if (error) return console.error(error);
  const box = $('posts-container');
  box.innerHTML = data.map(p => {
    const btn = (type, icon) => {
      const list = p.post_reactions.filter(r => r.reaction_type === type);
      return `<button class="react-btn ${list.some(r => r.user_id === currentUser.id) ? 'active' : ''}" onclick="toggleReaction(${p.id},'${type}')">${icon} <span>${list.length}</span></button>`;
    };
    return `<div class="post-item">
      <div class="post-avatar"><img src="${p.profiles.avatar_url}" alt="Avatar"></div>
      <div class="post-body">
        <div class="post-meta"><span class="post-username">${p.profiles.username}</span><span class="post-time">${fmtTime(p.created_at, ' น.')}</span></div>
        <div class="post-bubble">${p.content}</div>
        <div class="post-reactions">${btn('like', '👍')}${btn('heart', '❤️')}</div>
      </div>
    </div>`;
  }).join('');
  box.scrollTop = box.scrollHeight;
}

async function toggleReaction(post_id, reaction_type) {
  const payload = { post_id, user_id: currentUser.id, reaction_type };
  const { data } = await db.from('post_reactions').select('id').match(payload);
  await (data?.length ? db.from('post_reactions').delete().eq('id', data[0].id) : db.from('post_reactions').insert(payload));
  loadPosts();
}

// Real-Time Chat
async function loadChatHistory() {
  const { data, error } = await db.from('messages').select('*, profiles(username, avatar_url)').order('created_at', { ascending: true });
  if (error) return console.error(error);
  $('chat-messages').innerHTML = '';
  data.forEach(renderChatMessage);
}

function renderChatMessage(msg) {
  const box = $('chat-messages'), isMe = msg.user_id === currentUser.id;
  const avatar = `<div class="chat-icon-wrapper"><img src="${msg.profiles.avatar_url}" alt="Avatar"></div>`;
  const content = `<div class="chat-content"><div class="chat-meta"><span class="chat-username">${msg.profiles.username}</span><span class="chat-time">${fmtTime(msg.created_at)}</span></div><div class="chat-text">${msg.content}</div></div>`;
  box.insertAdjacentHTML('beforeend', `<div class="chat-item ${isMe ? 'right' : 'left'}">${isMe ? content + avatar : avatar + content}</div>`);
  box.scrollTop = box.scrollHeight;
}

async function sendChatMessage() {
  const content = $('chat-input').value.trim();
  if (!content) return;
  const { error } = await db.from('messages').insert({ user_id: currentUser.id, content });
  if (error) return alert('ส่งข้อความไม่สำเร็จ: ' + error.message);
  $('chat-input').value = '';
}

on('btn-send-chat', 'click', sendChatMessage);
on('chat-input', 'keypress', e => e.key === 'Enter' && sendChatMessage());

function subscribeRealtime() {
  if (chatSub) db.removeChannel(chatSub);
  chatSub = db.channel('public:messages').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, async ({ new: msg }) => {
    const { data: profiles } = await db.from('profiles').select('username, avatar_url').eq('id', msg.user_id).single();
    if (profiles) renderChatMessage({ ...msg, profiles });
  }).subscribe();
}
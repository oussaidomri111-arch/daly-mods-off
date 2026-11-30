const $ = (s) => document.querySelector(s);
async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}
function showMessage(text, good = false) {
  const el = $('#keyMessage');
  el.textContent = text;
  el.style.color = good ? '#53e6a0' : '#ff9bba';
}
async function refreshStatus() {
  try {
    const data = await api('/api/status');
    const el = $('#status');
    el.textContent = data.status === 'ONLINE' ? '● ONLINE' : '● MAINTENANCE';
    el.style.color = data.status === 'ONLINE' ? '#48e8a1' : '#ffc06b';
  } catch (_) {
    $('#status').textContent = '● STATUS UNAVAILABLE';
  }
}
$('#pasteBtn').addEventListener('click', async () => {
  try {
    $('#keyInput').value = await navigator.clipboard.readText();
    showMessage('Key pasted. Press Unlock Access.', true);
  } catch (_) {
    showMessage('Clipboard unavailable. Paste the key manually.');
  }
});
$('#unlockBtn').addEventListener('click', async () => {
  const key = $('#keyInput').value.trim();
  if (!key) return showMessage('Please enter your access key.');
  $('#unlockBtn').disabled = true;
  try {
    const result = await api('/api/unlock', { method: 'POST', body: JSON.stringify({ key }) });
    showMessage(result.message || 'Access granted!', true);
  } catch (error) {
    showMessage(error.message);
  } finally {
    $('#unlockBtn').disabled = false;
  }
});
$('#keyInput').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') $('#unlockBtn').click();
});
refreshStatus();

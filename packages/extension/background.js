// AIO Testing App Chrome Extension — Background Service Worker (Manifest V3)
const WS_URL = 'ws://127.0.0.1:8765';
const RECONNECT_ALARM = 'aio-ws-reconnect';
let socket = null;
let heartbeat = null;
let isRecording = false;
const pendingEvents = [];

function connect() {
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;
  try {
    socket = new WebSocket(WS_URL);
    socket.onopen = () => {
      updateBadge(isRecording ? 'REC' : 'ON', isRecording ? '#f43f5e' : '#10b981');
      socket.send(JSON.stringify({ type: 'STATUS_QUERY' }));
      while (pendingEvents.length > 0 && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(pendingEvents.shift()));
      }
      clearInterval(heartbeat);
      heartbeat = setInterval(() => {
        if (socket && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'PING' }));
        }
      }, 20000);
    };
    socket.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.channel === 'AIO_RECORDER_CONTROL') {
          isRecording = msg.action === 'START_RECORDING';
          updateBadge(isRecording ? 'REC' : 'IDLE', isRecording ? '#f43f5e' : '#10b981');
          broadcastTabs({ type: 'SET_RECORDING_STATUS', isRecording });
        } else if (msg.type === 'RECORDING_STATUS') {
          isRecording = Boolean(msg.isRecording);
          updateBadge(isRecording ? 'REC' : 'IDLE', isRecording ? '#f43f5e' : '#10b981');
          broadcastTabs({ type: 'SET_RECORDING_STATUS', isRecording });
        }
      } catch {}
    };
    socket.onclose = () => {
      clearInterval(heartbeat);
      updateBadge('OFF', '#64748b');
      socket = null;
    };
  } catch {}
}

function updateBadge(text, color) {
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
}

function broadcastTabs(msg) {
  chrome.tabs.query({}, (tabs) => {
    for (const tab of tabs) {
      if (tab.id !== undefined) {
        chrome.tabs.sendMessage(tab.id, msg).catch(() => {});
      }
    }
  });
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'DOM_EVENT') {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(msg));
    } else if (isRecording) {
      pendingEvents.push(msg);
    }
  }
});

chrome.alarms.create(RECONNECT_ALARM, { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === RECONNECT_ALARM) connect();
});

connect();

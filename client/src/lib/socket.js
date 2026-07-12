import { io } from 'socket.io-client';
import { getAccessToken } from './api';

let socket = null;

export function getSocket() { return socket; }

export function connectSocket() {
  const token = getAccessToken();
  socket = io(import.meta.env.VITE_SOCKET_URL, {
    auth: { token },
    autoConnect: true,
  });
  return socket;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}

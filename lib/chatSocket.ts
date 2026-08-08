import { io, Socket } from 'socket.io-client';
import { api } from './api';

type MessageHandler = (message: any) => void;
type TypingHandler = (data: { conversationId: string; userId: string }) => void;
type OnlineHandler = (data: { userId: string }) => void;

class ChatSocket {
  private socket: Socket | null = null;
  private listeners: Map<string, Set<Function>> = new Map();

  connect() {
    const token = api.getAccessToken();
    if (!token || this.socket?.connected) return;

    this.socket = io(`${api.getWsBase()}/chat`, {
      auth: { token },
      transports: ['websocket'],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
    });

    this.socket.on('connect', () => {
      if (__DEV__) console.log('Chat connected');
    });

    this.socket.on('disconnect', (reason) => {
      if (__DEV__) console.log('Chat disconnected:', reason);
    });

    this.socket.on('newMessage', (message) => {
      this.emit('newMessage', message);
    });

    this.socket.on('userTyping', (data) => {
      this.emit('userTyping', data);
    });

    this.socket.on('userStoppedTyping', (data) => {
      this.emit('userStoppedTyping', data);
    });

    this.socket.on('messagesRead', (data) => {
      this.emit('messagesRead', data);
    });

    this.socket.on('userOnline', (data) => {
      this.emit('userOnline', data);
    });

    this.socket.on('userOffline', (data) => {
      this.emit('userOffline', data);
    });
  }

  disconnect() {
    this.socket?.disconnect();
    this.socket = null;
  }

  sendMessage(conversationId: string, text: string, attachmentUrl?: string) {
    this.socket?.emit('sendMessage', { conversationId, text, attachmentUrl });
  }

  markRead(conversationId: string) {
    this.socket?.emit('markRead', { conversationId });
  }

  startTyping(conversationId: string) {
    this.socket?.emit('typing', { conversationId });
  }

  stopTyping(conversationId: string) {
    this.socket?.emit('stopTyping', { conversationId });
  }

  // Event system
  on(event: string, handler: Function) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(handler);
    return () => this.listeners.get(event)?.delete(handler);
  }

  private emit(event: string, data: any) {
    this.listeners.get(event)?.forEach(fn => fn(data));
  }

  get isConnected() {
    return this.socket?.connected ?? false;
  }
}

export const chatSocket = new ChatSocket();

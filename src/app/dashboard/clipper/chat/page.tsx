'use client';

import React, { useEffect, useState } from 'react';
import { MessageSquare, Send, ExternalLink, Trash2 } from 'lucide-react';

interface ChatMessage {
  id: number;
  sender: string;
  role: string;
  avatar: string;
  time: string;
  text: string;
}

export default function ClipperChatPage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [currentUser, setCurrentUser] = useState<{ name: string; role: string }>({
    name: 'Creator',
    role: 'CLIPPER',
  });
  const [input, setInput] = useState('');

  useEffect(() => {
    fetch('/api/auth/me', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (data?.authenticated && data?.user?.name) {
          setCurrentUser({
            name: data.user.name,
            role: data.user.role || 'CLIPPER',
          });
        }
      })
      .catch(() => {});
  }, []);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;

    const senderName = currentUser.name || 'Creator';
    setMessages((prev) => [
      ...prev,
      {
        id: Date.now(),
        sender: senderName,
        role: currentUser.role,
        avatar: senderName.trim().charAt(0).toUpperCase() || 'C',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        text: input.trim(),
      },
    ]);
    setInput('');
  };

  return (
    <div className="space-y-6 max-w-5xl h-[calc(100vh-140px)] flex flex-col">
      <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/[0.08] shrink-0">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white font-display">
            Creator Lounge &amp; Chat
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Real-time community lounge with brand campaign managers, editors, and administrators.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-rose-500/15 border border-white/10 hover:border-rose-500/30 text-slate-300 hover:text-rose-300 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Chat</span>
            </button>
          )}
          <a
            href="https://discord.com"
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] text-white text-xs font-bold flex items-center gap-1.5 transition-all shadow-md shadow-indigo-500/20"
          >
            <span>Open in Discord</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {/* Messages Thread Container */}
      <div className="flex-1 rounded-3xl bg-[#0c1022] border border-white/[0.08] p-5 overflow-y-auto space-y-4 flex flex-col justify-between">
        <div className="space-y-4 flex-1 flex flex-col">
          {messages.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-12 space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-purple-500/10 border border-purple-500/30 flex items-center justify-center text-cyan-400">
                <MessageSquare className="w-7 h-7" />
              </div>
              <div className="text-base font-bold text-white font-display">
                Creator Lounge is Clear
              </div>
              <p className="text-xs text-slate-400 max-w-sm leading-relaxed">
                No messages yet. Send a message below or open the official Discord community channel.
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isMe = msg.sender === currentUser.name;
              return (
                <div
                  key={msg.id}
                  className={`flex items-start gap-3 ${isMe ? 'flex-row-reverse' : ''}`}
                >
                  <div
                    className={`w-9 h-9 rounded-full font-bold flex items-center justify-center text-xs shrink-0 ${
                      isMe
                        ? 'bg-[#00B887] text-white'
                        : msg.role === 'BRAND'
                        ? 'bg-purple-600 text-white'
                        : 'bg-indigo-600 text-white'
                    }`}
                  >
                    {msg.avatar}
                  </div>

                  <div className={`max-w-lg space-y-1 ${isMe ? 'text-right' : ''}`}>
                    <div
                      className={`flex items-center gap-2 text-xs text-slate-400 ${
                        isMe ? 'justify-end' : ''
                      }`}
                    >
                      <span className="font-bold text-white">{msg.sender}</span>
                      <span className="text-[10px] font-mono">• {msg.time}</span>
                    </div>
                    <div
                      className={`p-3.5 rounded-2xl text-xs sm:text-sm leading-relaxed ${
                        isMe
                          ? 'bg-[#00B887] text-white rounded-tr-none'
                          : 'bg-white/[0.05] border border-white/10 text-slate-200 rounded-tl-none'
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Input Bar */}
        <form onSubmit={handleSend} className="pt-4 border-t border-white/[0.08] flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type a message to the ClipMatrix creator community..."
            className="flex-1 px-4 py-3 rounded-2xl bg-white/[0.04] border border-white/10 text-white placeholder-slate-500 text-sm outline-none focus:border-[#00B887] transition-all"
          />
          <button
            type="submit"
            className="p-3 rounded-2xl bg-[#00B887] hover:bg-[#009E74] text-white transition-all shadow-md shadow-emerald-500/20 cursor-pointer"
          >
            <Send className="w-5 h-5" />
          </button>
        </form>
      </div>
    </div>
  );
}

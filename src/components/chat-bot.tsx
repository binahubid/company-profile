"use client";

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, MessageSquare, X, Send, User, Loader2 } from 'lucide-react';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useLocale } from '@/i18n/use-locale';
import { stripLocaleFromPathname } from '@/i18n/config';
import { useLegalModal } from '@/components/legal';
import { appApiUrl } from '@/lib/public-api';
import { ProgramJourneyLink } from '@/components/program-journey-link';

type ChatLink = { label: string; href: string };
type Message = { role: "user" | "assistant"; content: string; links?: ChatLink[] };
type Session = { sessionId: string; sessionToken: string };
type ChatResponse = Partial<Session> & { success: boolean; response?: string; links?: unknown; code?: string };

function officialLinks(value: unknown): ChatLink[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 3).flatMap(link => {
    if (typeof link?.href !== "string" || typeof link.label !== "string" || !link.label.trim()) return [];
    try {
      const url = new URL(link.href);
      if (!["https://binahub.id", "https://app.binahub.id", "https://journey.binahub.id"].includes(url.origin)
        || url.username || url.password || url.search || url.pathname.startsWith("/admin")) return [];
      return [{ href: url.href, label: link.label.slice(0, 100) }];
    } catch {
      return [];
    }
  });
}

export function ChatBot() {
  const pathname = usePathname();
  const { openPrivacyModal } = useLegalModal();
  const locale = useLocale();
  const copy = useMemo(() => locale === 'en'
    ? ({
        greeting: "Hi, I’m Bina. Ask me about BinaHub’s programs, competencies, or diagnostics.",
        systemError: "Your message could not be answered. Please try again in a moment.",
        connectionError: "Connection lost. Please check your network and try again.",
        limited: "You’ve reached the chat limit for now. Try again later or use the contact page.",
        typing: "Bina is preparing an answer…",
        placeholder: "Ask about BinaHub…",
        suggestions: [
          ["Individual diagnosis", "How do I start Individual Self Diagnostic?"],
          ["Team diagnosis", "How do I start Team Diagnosis?"],
          ["Program recommendations", "How do program recommendations work?"],
          ["Signature Solutions", "What is the Signature Solutions catalog?"],
        ],
      })
    : ({
        greeting: "Halo, saya Bina. Tanyakan program, kompetensi, atau diagnosis BinaHub.",
        systemError: "Pesan Anda belum bisa dijawab. Silakan coba lagi.",
        connectionError: "Koneksi terputus. Periksa jaringan Anda dan coba lagi.",
        limited: "Batas chat sementara tercapai. Coba lagi nanti atau hubungi kami melalui halaman kontak.",
        typing: "Bina sedang menyiapkan jawaban…",
        placeholder: "Tanya tentang BinaHub…",
        suggestions: [
          ["Diagnosis individu", "Bagaimana cara mulai diagnosis individu?"],
          ["Diagnosis tim", "Bagaimana cara mulai diagnosis tim?"],
          ["Rekomendasi program", "Bagaimana cara mendapatkan rekomendasi program?"],
          ["Signature Solutions", "Apa itu katalog Signature Solutions?"],
        ],
      }), [locale]);
  const [isOpen, setIsOpen] = useState(false);
  const [heroPassed, setHeroPassed] = useState(false);
  const isHome = stripLocaleFromPathname(pathname || "/") === "/";

  useEffect(() => {
    if (!isHome) return;
    const hero = document.getElementById("home-hero");
    if (!hero) return;
    const observer = new IntersectionObserver(([entry]) => setHeroPassed(entry.boundingClientRect.bottom <= 0));
    observer.observe(hero);
    return () => observer.disconnect();
  }, [isHome]);
  const [messages, setMessages] = useState<Message[]>([
    { role: 'assistant', content: copy.greeting }
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const session = useRef<Session | null>(null);
  const sending = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void Promise.resolve().then(() => {
      setMessages(current => current.length === 1 ? [{ role: "assistant", content: copy.greeting }] : current);
    });
  }, [copy.greeting]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("chat") === "open") {
      for (const field of ["chat", "name", "company", "score"]) url.searchParams.delete(field);
      window.history.replaceState(window.history.state, "", url);
      void Promise.resolve().then(() => setIsOpen(true));
    }

    const handleHashChange = () => {
      if (window.location.hash === "#chatbot") {
        setIsOpen(true);
        window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      }
    };
    if (url.hash === "#chatbot") void Promise.resolve().then(handleHashChange);
    window.addEventListener("hashchange", handleHashChange);

    const handleOpenChat = () => {
      setIsOpen(true);
    };
    window.addEventListener('open-chatbot', handleOpenChat);

    const handleDocumentClick = (e: MouseEvent) => {
      const closestLink = e.target instanceof Element ? e.target.closest('a') : null;
      if (closestLink) {
        const href = closestLink.getAttribute('href');
        if (href === '#chatbot' || href === '/#chatbot' || href?.endsWith('#chatbot')) {
          e.preventDefault();
          setIsOpen(true);
        }
      }
    };
    document.addEventListener('click', handleDocumentClick);

    return () => {
      window.removeEventListener('hashchange', handleHashChange);
      window.removeEventListener('open-chatbot', handleOpenChat);
      document.removeEventListener('click', handleDocumentClick);
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
    }
  }, [messages, isOpen]);

  useEffect(() => {
    if (isOpen) inputRef.current?.focus();
  }, [isOpen]);

  async function send(text: string) {
    const question = text.trim();
    if (!question || sending.current) return;
    sending.current = true;
    const history = messages.slice(1).slice(-8).map(({ role, content }) => ({ role, content }));
    setInput("");
    setMessages(previous => [...previous, { role: "user", content: question }]);
    setIsLoading(true);

    const request = async () => {
      const response = await fetch(appApiUrl("/api/chat"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(28_000),
        body: JSON.stringify({ message: question, ...session.current,
          ...(session.current ? {} : { history }), context: { locale } }),
      });
      const data: ChatResponse = await response.json();
      return { response, data };
    };
    try {
      let result = await request();
      if (result.response.status === 403 && result.data.code === "CHAT_SESSION_INVALID" && session.current) {
        session.current = null;
        result = await request();
      }
      const { response, data } = result;
      if (response.ok && data.success && typeof data.response === "string") {
        const content = data.response;
        if (data.sessionId && data.sessionToken) {
          session.current = { sessionId: data.sessionId, sessionToken: data.sessionToken };
        }
        setMessages(previous => [...previous, { role: "assistant", content, links: officialLinks(data.links) }]);
      } else {
        setMessages(previous => [...previous, { role: "assistant", content: response.status === 429 ? copy.limited : copy.systemError }]);
      }
    } catch {
      setMessages(previous => [...previous, { role: "assistant", content: copy.connectionError }]);
    } finally {
      sending.current = false;
      setIsLoading(false);
    }
  }

  const closeChat = () => {
    setIsOpen(false);
    requestAnimationFrame(() => document.getElementById('chatbot-trigger')?.focus());
  };
  if (pathname?.startsWith('/admin')) {
    return null;
  }

  return (
    <>
      {/* Floating Button */}
      <motion.button
        id="chatbot-trigger"
        type="button"
        aria-label={locale === 'en' ? 'Open BinaHub chat' : 'Buka chat BinaHub'}
        aria-controls="chatbot-window"
        aria-expanded={isOpen}
        initial={{ scale: 0, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        whileTap={{ scale: 0.98 }}
        onClick={() => setIsOpen(true)}
        className={`fixed bottom-6 right-6 z-50 flex h-14 w-14 items-center justify-center rounded-[16px] border border-white/10 bg-[#0B2C6B] shadow-[0_18px_54px_-36px_rgba(11,44,107,0.72)] ${isOpen || (isHome && !heroPassed) ? 'hidden' : 'flex'}`}
      >
        <MessageSquare aria-hidden="true" className="text-white w-6 h-6 relative z-10" />
      </motion.button>

      {/* Chat Window */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            id="chatbot-window"
            role="region"
            aria-label={locale === 'en' ? 'BinaHub chat' : 'Chat BinaHub'}
            onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); closeChat(); } }}
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-x-4 bottom-6 z-50 flex h-[600px] max-h-[80dvh] flex-col overflow-hidden rounded-[16px] border border-black/5 bg-white shadow-[0_24px_76px_-48px_rgba(11,44,107,0.48)] sm:left-auto sm:right-6 sm:w-[400px]"
          >
            {/* Header */}
            <div className="bg-[#0B2C6B] p-4 flex items-center justify-between relative overflow-hidden">
              <div className="absolute right-0 top-0 h-24 w-40 translate-x-10 -translate-y-10 bg-[#D9A441]/8 blur-2xl" />
              <div className="flex items-center gap-3 relative z-10">
                <div className="w-10 h-10 rounded-full flex items-center justify-center overflow-hidden border border-white/20 relative">
                  <Image 
                    src="/Avatar-Bina.png" 
                    alt="Bina" 
                    fill 
                    sizes="40px"
                    className="object-cover"
                  />
                </div>
                <div>
                  <h3 className="text-white font-semibold text-sm">Bina</h3>
                  <p className="text-white/60 text-xs">Executive Concierge AI</p>
                </div>
              </div>
              <button 
                type="button"
                aria-label={locale === 'en' ? 'Close chat' : 'Tutup chat'}
                onClick={closeChat}
                className="grid h-11 w-11 place-items-center text-white/85 hover:text-white transition-colors relative z-10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Messages Area */}
            <div role="log" aria-live="polite" className="flex-1 overflow-y-auto p-4 bg-[#F5F7FA] flex flex-col gap-4">
              {messages.map((msg, idx) => {
                const isBot = msg.role === 'assistant';
                return (
                  <motion.div 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    key={idx} 
                    className={`flex gap-3 max-w-[85%] ${isBot ? 'self-start' : 'self-end flex-row-reverse'}`}
                  >
                    <div className="w-8 h-8 rounded-full flex-shrink-0 flex items-center justify-center overflow-hidden border border-black/5 relative">
                      {isBot ? (
                        <Image 
                          src="/Avatar-Bina.png" 
                          alt="Bina" 
                          fill 
                          sizes="32px"
                          className="object-cover"
                        />
                      ) : (
                        <div className="w-full h-full bg-[#D9A441] flex items-center justify-center">
                          <User className="text-white w-4 h-4" />
                        </div>
                      )}
                    </div>
                    <div className={`min-w-0 rounded-[12px] p-3 text-sm leading-relaxed ${
                      isBot 
                        ? 'bg-white border border-black/5 text-[#4A4C54] rounded-tl-sm' 
                        : 'bg-[#0B2C6B] text-white rounded-tr-sm'
                    }`}>
                      <p className="whitespace-pre-line break-words">{msg.content}</p>
                      {msg.links?.length ? <ul className="mt-3 space-y-1">
                        {msg.links.map(link => <li key={link.href}>
                          <ProgramJourneyLink href={link.href} className="inline-flex min-h-10 items-center gap-2 rounded-md bg-[#EEF3FA] px-2.5 py-1.5 font-semibold text-[#0B2C6B] hover:bg-[#E3EBF8] focus-visible:outline-2 focus-visible:outline-[#0B2C6B]">
                            {link.label}<ArrowRight size={14} aria-hidden="true" className="shrink-0" />
                          </ProgramJourneyLink>
                        </li>)}
                      </ul> : null}
                    </div>
                  </motion.div>
                );
              })}
              {messages.length === 1 && (
                <ul className="grid grid-cols-2 gap-2">
                  {copy.suggestions.map(([label, question]) => <li key={label}>
                    <button type="button" className="min-h-11 w-full rounded-md border border-[#D4DEEC] bg-white px-2 py-1.5 text-left text-xs font-semibold leading-4 text-[#0B2C6B] hover:bg-[#EAF0F8] focus-visible:outline-2 focus-visible:outline-[#0B2C6B]"
                      onClick={() => void send(question)}>{label}</button>
                  </li>)}
                </ul>
              )}
              {isLoading && (
                <div className="flex gap-3 max-w-[85%] self-start">
                  <div className="w-8 h-8 rounded-full flex-shrink-0 flex items-center justify-center overflow-hidden border border-black/5 relative">
                    <Image 
                      src="/Avatar-Bina.png" 
                      alt="Bina" 
                      fill 
                      sizes="32px"
                      className="object-cover"
                    />
                  </div>
                  <div className="flex items-center gap-2 rounded-[12px] rounded-tl-sm border border-black/5 bg-white p-4">
                    <Loader2 className="w-4 h-4 text-[#0B2C6B] animate-spin" />
                    <span className="text-xs text-gray-400">{copy.typing}</span>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Input Area */}
            <div className="p-4 bg-white border-t border-black/5">
              <form onSubmit={event => { event.preventDefault(); void send(input); }} className="relative flex items-center">
                <input
                  ref={inputRef}
                  type="text"
                  maxLength={2000}
                  aria-label={locale === 'en' ? 'Message to Bina' : 'Pesan untuk Bina'}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={copy.placeholder}
                  className="w-full bg-[#F5F7FA] border border-black/5 rounded-full py-3 pl-4 pr-16 text-base focus:outline-none focus:border-[#0B2C6B]/30 transition-colors"
                  disabled={isLoading}
                />
                <button
                  type="submit"
                  aria-label={locale === 'en' ? 'Send message' : 'Kirim pesan'}
                  disabled={!input.trim() || isLoading}
                  className="absolute right-1 w-11 h-11 bg-[#0B2C6B] rounded-full flex items-center justify-center text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors hover:bg-black"
                >
                  <Send className="w-4 h-4 ml-0.5" />
                </button>
              </form>
              <div className="text-center mt-3">
                <span className="text-xs text-[#52617A] font-medium">Powered by BinaHub AI</span>
                <span className="text-gray-300">•</span>
                <button
                  type="button"
                  onClick={openPrivacyModal}
                  className="min-h-11 px-2 text-xs text-[#52617A] font-medium underline hover:text-[#0B2C6B] transition-colors cursor-pointer"
                >
                  {locale === 'en' ? 'Privacy' : 'Privasi'}
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

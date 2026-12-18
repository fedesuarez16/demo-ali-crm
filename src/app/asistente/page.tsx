'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import AppLayout from '../components/AppLayout';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import { Check, Copy, FileDown, FileText, Image as ImageIcon, Loader2, Mic, Paperclip, Pencil, Square, Trash2, X } from 'lucide-react';
import ModelosTemplatesDialog from '../components/ModelosTemplatesDialog';
import MensajeMarkdown from '../components/asistente/MensajeMarkdown';
import { descargarComoWord, prepararArchivo, subirAdjuntos } from '../components/asistente/archivos';
import { useDictado } from '../components/asistente/useDictado';
import { unirDictado } from '@/lib/asistente/voz';
import { ACCEPT_ADJUNTOS, MAX_ADJUNTOS, clasificarAdjunto, type Adjunto } from '@/lib/asistente/adjuntos';

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  attachments?: Adjunto[];
  created_at: string;
};

function ChipAdjunto({ nombre, tipo, onQuitar }: { nombre: string; tipo: string; onQuitar?: () => void }) {
  const Icono = tipo === 'imagen' ? ImageIcon : FileText;
  return (
    <span className="inline-flex max-w-[14rem] items-center gap-1.5 rounded-lg border border-border bg-muted/60 px-2 py-1 text-xs text-foreground">
      <Icono size={13} className="shrink-0 text-muted-foreground" />
      <span className="truncate">{nombre}</span>
      {onQuitar && (
        <button type="button" onClick={onQuitar} title="Quitar" className="shrink-0 text-muted-foreground hover:text-foreground">
          <X size={12} />
        </button>
      )}
    </span>
  );
}

type Conversation = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
};

function AsistentePageContent() {
  // Único asistente: Documentación. Usa el id 'modelos' porque ahí viven las plantillas cargadas.
  const assistantId = 'modelos';
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loadingList, setLoadingList] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendientes, setPendientes] = useState<File[]>([]);
  const [preparando, setPreparando] = useState(false);
  const [arrastrando, setArrastrando] = useState(false);
  const [copiadoId, setCopiadoId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const dictado = useDictado(
    (texto) => {
      setInput((prev) => unirDictado(prev, texto));
      setTimeout(() => textareaRef.current?.focus(), 0);
    },
    (msg) => setError(msg)
  );
  const dictando = dictado.estado !== 'inactivo';

  const agregarArchivos = async (lista: FileList | File[]) => {
    const nuevos = Array.from(lista);
    if (nuevos.length === 0) return;
    setError(null);
    setPreparando(true);
    try {
      const listos = await Promise.all(nuevos.map(prepararArchivo));
      setPendientes((prev) => {
        const todos = [...prev, ...listos];
        if (todos.length > MAX_ADJUNTOS) setError(`Máximo ${MAX_ADJUNTOS} archivos por mensaje.`);
        return todos.slice(0, MAX_ADJUNTOS);
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo preparar el archivo');
    } finally {
      setPreparando(false);
    }
  };

  const copiar = async (m: ChatMessage) => {
    await navigator.clipboard.writeText(m.content);
    setCopiadoId(m.id);
    setTimeout(() => setCopiadoId((id) => (id === m.id ? null : id)), 1500);
  };

  const scrollToBottom = () => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const loadConversations = useCallback(async () => {
    setLoadingList(true);
    setError(null);
    try {
      const res = await fetch('/api/ai-chat');
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'No se pudo cargar el historial');
        setConversations([]);
        return;
      }
      setConversations(data.conversations || []);
    } catch {
      setError('Error de red al cargar conversaciones');
      setConversations([]);
    } finally {
      setLoadingList(false);
    }
  }, []);

  const loadMessages = useCallback(
    async (conversationId: string, opts?: { silent?: boolean }) => {
      if (!opts?.silent) setLoadingMessages(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/ai-chat?conversationId=${encodeURIComponent(conversationId)}`
        );
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'No se pudieron cargar los mensajes');
          setMessages([]);
          return;
        }
        setMessages(data.messages || []);
      } catch {
        setError('Error de red al cargar mensajes');
        setMessages([]);
      } finally {
        if (!opts?.silent) setLoadingMessages(false);
      }
    },
    []
  );

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    scrollToBottom();
  }, [messages, sending]);

  const startRename = (id: string, currentTitle: string) => {
    setEditingId(id);
    setEditTitle(currentTitle);
  };

  const cancelRename = () => {
    setEditingId(null);
    setEditTitle('');
  };

  const submitRename = async () => {
    if (!editingId || !editTitle.trim()) {
      cancelRename();
      return;
    }
    const id = editingId;
    cancelRename();
    await fetch('/api/ai-chat', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: id, title: editTitle.trim() }),
    });
    await loadConversations();
  };

  const executeDelete = async (id: string) => {
    setDeletingId(id);
    setConfirmDeleteId(null);
    try {
      await fetch(`/api/ai-chat?conversationId=${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (activeConversationId === id) {
        setActiveConversationId(null);
        setMessages([]);
      }
      await loadConversations();
    } finally {
      setDeletingId(null);
    }
  };

  const startNewChat = () => {
    setActiveConversationId(null);
    setMessages([]);
    setInput('');
    setPendientes([]);
    setError(null);
  };

  const selectConversation = (id: string) => {
    setActiveConversationId(id);
    setInput('');
    setError(null);
    void loadMessages(id);
  };

  const sendMessage = async () => {
    const text = input.trim();
    const archivos = pendientes;
    if ((!text && archivos.length === 0) || sending || preparando || dictando) return;

    setSending(true);
    setError(null);
    setInput('');
    setPendientes([]);

    const optimisticUser: ChatMessage = {
      id: `temp-${Date.now()}`,
      role: 'user',
      content: text,
      attachments: archivos.map((f) => ({ path: '', nombre: f.name, mime: f.type, tamano: f.size, tipo: clasificarAdjunto(f.type, f.name) ?? 'pdf' })),
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);

    let attachments: Adjunto[] = [];
    try {
      attachments = archivos.length > 0 ? await subirAdjuntos(archivos) : [];
    } catch (e) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id));
      setInput(text);
      setPendientes(archivos);
      setError(e instanceof Error ? e.message : 'No se pudieron subir los archivos');
      setSending(false);
      return;
    }

    try {
      const res = await fetch('/api/ai-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId: activeConversationId,
          content: text,
          assistantId,
          attachments,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id));
        setInput(text);
        setError(data.error || 'No se pudo obtener respuesta');
        return;
      }

      const newConvId = data.conversationId as string;
      setActiveConversationId(newConvId);
      await loadMessages(newConvId, { silent: true });
      await loadConversations();
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id));
      setError('Error de red al enviar el mensaje');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage();
  };

  const suggestions = [
    'Sacame la nomenclatura catastral de esta escritura',
    'Decime qué es lo importante de esta escritura',
    'Armame la reserva ad referéndum con los datos de estos documentos',
    'Checklist antes de una visita a propiedad',
  ];

  return (
    <AppLayout>
      <div className="flex h-[calc(100vh-8px)] min-h-[480px] border-t border-border bg-background">
        {/* Lista de conversaciones */}
        <aside className="hidden w-[260px] shrink-0 flex-col border-r border-border bg-muted/30 md:flex">
          <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-[18px]">
            <span className="text-sm font-semibold text-foreground">Chats</span>
            <Button type="button" size="sm" variant="secondary" onClick={startNewChat}>
              Nuevo
            </Button>
          </div>
          <ScrollArea className="flex-1">
            <div className="p-2 space-y-1">
              {loadingList ? (
                <p className="px-2 py-3 text-xs text-muted-foreground">Cargando…</p>
              ) : conversations.length === 0 ? (
                <p className="px-2 py-3 text-xs text-muted-foreground">
                  Sin conversaciones aún. Escribe abajo para empezar.
                </p>
              ) : (
                conversations.map((c) => (
                  <div
                    key={c.id}
                    className={cn(
                      'group relative w-full rounded-lg text-left text-sm transition-colors',
                      activeConversationId === c.id
                        ? 'bg-background font-medium text-foreground shadow-sm ring-1 ring-border'
                        : 'text-muted-foreground hover:bg-muted/80 hover:text-foreground'
                    )}
                  >
                    {editingId === c.id ? (
                      <input
                        autoFocus
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onBlur={() => void submitRename()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') { e.preventDefault(); void submitRename(); }
                          if (e.key === 'Escape') cancelRename();
                        }}
                        className="w-full rounded-lg bg-background px-3 py-2 text-sm text-foreground outline-none ring-2 ring-ring"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => selectConversation(c.id)}
                        className="w-full rounded-lg px-3 py-2 text-left"
                      >
                        <span className="line-clamp-2 pr-10">{c.title}</span>
                        <span className="mt-1 block text-[10px] text-muted-foreground">
                          {new Date(c.updated_at).toLocaleString()}
                        </span>
                      </button>
                    )}

                    {editingId !== c.id && (
                      <div className="absolute right-1.5 top-1.5 hidden items-center gap-0.5 group-hover:flex">
                        <button
                          type="button"
                          title="Renombrar"
                          onClick={(e) => { e.stopPropagation(); startRename(c.id, c.title); }}
                          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <Pencil size={12} />
                        </button>
                        <button
                          type="button"
                          title="Eliminar"
                          disabled={deletingId === c.id}
                          onClick={(e) => { e.stopPropagation(); setConfirmDeleteId(c.id); }}
                          className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </ScrollArea>
        </aside>

        {/* Área principal */}
        <div
          className="relative flex min-w-0 flex-1 flex-col"
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes('Files')) return;
            e.preventDefault();
            setArrastrando(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setArrastrando(false);
          }}
          onDrop={(e) => {
            if (!e.dataTransfer.files.length) return;
            e.preventDefault();
            setArrastrando(false);
            void agregarArchivos(e.dataTransfer.files);
          }}
        >
          {arrastrando && (
            <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-background/90 text-sm font-medium text-foreground">
              Soltá los archivos para adjuntarlos (fotos, PDF, Word)
            </div>
          )}
          <header className="flex items-center justify-between gap-3 border-b border-border bg-card px-4 py-3">
            <div className="min-w-0">
              <h1 className="truncate text-lg font-semibold tracking-tight text-foreground">
                Documentación
              </h1>
              <p className="truncate text-xs text-muted-foreground">
                Adjuntá fotos, PDF o Word · completa plantillas · historial guardado
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="md:hidden shrink-0"
                onClick={startNewChat}
              >
                Nuevo chat
              </Button>
            </div>
          </header>

          {error && (
            <div
              className="mx-4 mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              role="alert"
            >
              {error}
            </div>
          )}

          <ScrollArea className="flex-1">
            <div className="mx-auto max-w-3xl px-4 py-6 space-y-6">
              {loadingMessages && activeConversationId ? (
                <div className="flex justify-center py-12 text-sm text-muted-foreground">
                  Cargando mensajes…
                </div>
              ) : messages.length === 0 && !sending ? (
                <div className="rounded-2xl border border-border bg-muted/20 px-6 py-10 text-center">
                  <p className="text-sm text-muted-foreground mb-6">
                    Preguntá lo que necesites o adjuntá documentos (fotos, PDF, Word) con el clip,
                    arrastrándolos o pegándolos. El asistente los lee y los recuerda durante toda la
                    conversación.
                  </p>
                  <p className="text-xs font-medium text-muted-foreground mb-3">Sugerencias</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {suggestions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setInput(s)}
                        className="rounded-full border border-border bg-background px-3 py-1.5 text-xs text-foreground transition-colors hover:bg-muted"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {messages.map((m) => (
                <div
                  key={m.id}
                  className={cn(
                    'flex',
                    m.role === 'user' ? 'justify-end' : 'justify-start'
                  )}
                >
                  <div
                    className={cn(
                      'flex flex-col gap-1',
                      m.role === 'user' ? 'max-w-[min(100%,36rem)] items-end' : 'w-full max-w-full items-start'
                    )}
                  >
                    {m.attachments && m.attachments.length > 0 && (
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {m.attachments.map((a, i) => (
                          <ChipAdjunto key={`${a.path}-${i}`} nombre={a.nombre} tipo={a.tipo} />
                        ))}
                      </div>
                    )}
                    {m.role === 'user' ? (
                      m.content && (
                        <div className="rounded-2xl bg-primary px-4 py-3 text-sm leading-relaxed text-primary-foreground shadow-sm">
                          <p className="whitespace-pre-wrap break-words">{m.content}</p>
                        </div>
                      )
                    ) : (
                      <>
                        <div className="w-full rounded-2xl border border-border bg-card px-4 py-3 text-sm leading-relaxed text-card-foreground shadow-sm">
                          <MensajeMarkdown texto={m.content} />
                        </div>
                        <div className="flex gap-1 pl-1">
                          <button
                            type="button"
                            onClick={() => void copiar(m)}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            {copiadoId === m.id ? <Check size={13} /> : <Copy size={13} />}
                            {copiadoId === m.id ? 'Copiado' : 'Copiar'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void descargarComoWord(
                                m.content,
                                conversations.find((c) => c.id === activeConversationId)?.title
                              )
                            }
                            className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <FileDown size={13} />
                            Descargar Word
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ))}

              {sending && (
                <div className="flex justify-start">
                  <div className="rounded-2xl border border-border bg-card px-4 py-3 shadow-sm">
                    <div className="flex gap-1.5">
                      <span className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground/60 [animation-delay:-0.3s]" />
                      <span className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground/60 [animation-delay:-0.15s]" />
                      <span className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground/60" />
                    </div>
                  </div>
                </div>
              )}

              <div ref={bottomRef} />
            </div>
          </ScrollArea>

          <div className="border-t border-border bg-card p-4">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ACCEPT_ADJUNTOS}
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void agregarArchivos(e.target.files);
                e.target.value = '';
              }}
            />
            {(pendientes.length > 0 || preparando) && (
              <div className="mx-auto mb-2 flex max-w-3xl flex-wrap gap-1.5">
                {pendientes.map((f, i) => (
                  <ChipAdjunto
                    key={`${f.name}-${i}`}
                    nombre={f.name}
                    tipo={f.type.startsWith('image/') ? 'imagen' : 'doc'}
                    onQuitar={() => setPendientes((prev) => prev.filter((_, j) => j !== i))}
                  />
                ))}
                {preparando && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 text-xs text-muted-foreground">
                    <Loader2 size={12} className="animate-spin" /> Preparando…
                  </span>
                )}
              </div>
            )}
            {dictando && (
              <div className="mx-auto mb-2 flex max-w-3xl items-center gap-3 rounded-xl border border-border bg-muted/40 px-3 py-2 text-sm">
                {dictado.estado === 'grabando' ? (
                  <>
                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" />
                    <span className="font-medium text-foreground">
                      Escuchando… {Math.floor(dictado.segundos / 60)}:{String(dictado.segundos % 60).padStart(2, '0')}
                    </span>
                    <span className="hidden text-xs text-muted-foreground sm:inline">
                      Hablá tranquilo; el texto aparece en la caja para que lo revises.
                    </span>
                    <div className="ml-auto flex gap-1.5">
                      <Button type="button" size="sm" variant="ghost" onClick={dictado.cancelar}>
                        Cancelar
                      </Button>
                      <Button type="button" size="sm" onClick={dictado.detener}>
                        <Square size={12} className="mr-1.5 fill-current" /> Listo
                      </Button>
                    </div>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-2 text-muted-foreground">
                    <Loader2 size={14} className="animate-spin" /> Transcribiendo…
                  </span>
                )}
              </div>
            )}
            <form
              onSubmit={handleSubmit}
              className="mx-auto flex max-w-3xl gap-2 rounded-2xl border border-border bg-background p-2 shadow-sm focus-within:ring-2 focus-within:ring-ring/20"
            >
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="shrink-0 self-end"
                title="Adjuntar fotos, PDF o Word"
                disabled={sending || pendientes.length >= MAX_ADJUNTOS}
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip size={18} />
              </Button>
              {dictado.soportado && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn('shrink-0 self-end', dictado.estado === 'grabando' && 'text-red-500')}
                  title={dictado.estado === 'grabando' ? 'Terminar dictado' : 'Dictar por voz'}
                  disabled={sending || dictado.estado === 'transcribiendo'}
                  onClick={() => (dictado.estado === 'grabando' ? dictado.detener() : void dictado.iniciar())}
                >
                  <Mic size={18} />
                </Button>
              )}
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                onPaste={(e) => {
                  const archivos = Array.from(e.clipboardData.files);
                  if (archivos.length > 0) {
                    e.preventDefault();
                    void agregarArchivos(archivos);
                  }
                }}
                placeholder="Escribí un mensaje o adjuntá archivos… (Enter envía, Shift+Enter nueva línea)"
                rows={1}
                disabled={sending}
                className="max-h-40 min-h-[44px] flex-1 resize-none bg-transparent px-3 py-2.5 text-sm outline-none placeholder:text-muted-foreground disabled:opacity-50"
              />
              <ModelosTemplatesDialog assistantId={assistantId} disabled={sending} />
              <Button
                type="submit"
                disabled={sending || preparando || dictando || (!input.trim() && pendientes.length === 0)}
                className="shrink-0 self-end"
              >
                Enviar
              </Button>
            </form>
          </div>
        </div>
      </div>
        {/* Dialog confirmar eliminación */}
        <Dialog open={!!confirmDeleteId} onOpenChange={(open) => { if (!open) setConfirmDeleteId(null); }}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Eliminar conversación</DialogTitle>
              <DialogDescription>
                Esta acción no se puede deshacer. Se eliminarán todos los mensajes de la conversación.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button variant="outline" onClick={() => setConfirmDeleteId(null)}>
                Cancelar
              </Button>
              <Button
                variant="destructive"
                onClick={() => confirmDeleteId && void executeDelete(confirmDeleteId)}
              >
                Eliminar
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </AppLayout>
  );
}

export default function AsistentePage() {
  return (
    <Suspense
      fallback={
        <AppLayout>
          <div className="flex items-center justify-center h-screen">
            <div className="text-center">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600 mx-auto mb-4" />
              <h2 className="text-xl font-semibold text-slate-800">Cargando asistente…</h2>
            </div>
          </div>
        </AppLayout>
      }
    >
      <AsistentePageContent />
    </Suspense>
  );
}

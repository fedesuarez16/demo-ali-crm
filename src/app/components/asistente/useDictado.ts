'use client';

// Graba del micrófono con MediaRecorder y transcribe con /api/ai-chat/transcribir.
// El texto vuelve por onTexto para que el usuario lo revise antes de enviar.

import { useCallback, useEffect, useRef, useState } from 'react';
import { BITRATE_DICTADO, MAX_SEGUNDOS_DICTADO } from '@/lib/asistente/voz';

export type EstadoDictado = 'inactivo' | 'grabando' | 'transcribiendo';

const FORMATOS = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

export function useDictado(onTexto: (texto: string) => void, onError: (error: string) => void) {
  const [estado, setEstado] = useState<EstadoDictado>('inactivo');
  const [segundos, setSegundos] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cancelarRef = useRef(false);
  const onTextoRef = useRef(onTexto);
  const onErrorRef = useRef(onError);
  onTextoRef.current = onTexto;
  onErrorRef.current = onError;

  // Se detecta después de montar: en el server no hay navigator (evita error de hidratación).
  const [soportado, setSoportado] = useState(false);
  useEffect(() => {
    setSoportado(!!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined');
  }, []);

  const liberar = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
  };

  useEffect(
    () => () => {
      cancelarRef.current = true;
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
      liberar();
    },
    []
  );

  const transcribir = async (blob: Blob) => {
    setEstado('transcribiendo');
    try {
      const form = new FormData();
      form.append('audio', new File([blob], 'dictado', { type: blob.type }));
      const res = await fetch('/api/ai-chat/transcribir', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo transcribir');
      if (data.texto) onTextoRef.current(data.texto);
      else onErrorRef.current('No se entendió nada en el audio. Probá de nuevo más cerca del micrófono.');
    } catch (e) {
      onErrorRef.current(e instanceof Error ? e.message : 'No se pudo transcribir');
    } finally {
      setEstado('inactivo');
    }
  };

  const detener = useCallback(() => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }, []);

  const cancelar = useCallback(() => {
    cancelarRef.current = true;
    detener();
  }, [detener]);

  const iniciar = useCallback(async () => {
    if (!soportado) {
      onErrorRef.current('Este navegador no permite grabar audio.');
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      onErrorRef.current('No hay permiso para usar el micrófono. Habilitalo en el candado de la barra de direcciones.');
      return;
    }

    const mimeType = FORMATOS.find((f) => MediaRecorder.isTypeSupported(f));
    const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: BITRATE_DICTADO });
    const partes: Blob[] = [];
    cancelarRef.current = false;
    streamRef.current = stream;
    recorderRef.current = recorder;

    recorder.ondataavailable = (e) => e.data.size > 0 && partes.push(e.data);
    recorder.onstop = () => {
      const tipo = recorder.mimeType || mimeType || 'audio/webm';
      liberar();
      if (cancelarRef.current) {
        setEstado('inactivo');
        return;
      }
      void transcribir(new Blob(partes, { type: tipo }));
    };

    recorder.start();
    setSegundos(0);
    setEstado('grabando');
    timerRef.current = setInterval(() => {
      setSegundos((s) => {
        if (s + 1 >= MAX_SEGUNDOS_DICTADO) detener();
        return s + 1;
      });
    }, 1000);
  }, [soportado, detener]);

  return { estado, segundos, soportado, iniciar, detener, cancelar };
}

-- Asistente IA: adjuntos (fotos, PDF, Word) por mensaje.
-- Los archivos viven en un bucket PRIVADO sin policies: escrituras y DNIs no deben ser
-- legibles con la anon key. Solo el server (service role) firma subidas y descarga.

ALTER TABLE public.ai_messages
  ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb;

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('asistente-adjuntos', 'asistente-adjuntos', false, 20971520)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 20971520;

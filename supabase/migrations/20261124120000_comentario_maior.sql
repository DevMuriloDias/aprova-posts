-- Pedidos de ajuste mais longos: o limite do comentário passa de 2.000 para 10.000 caracteres.
-- (O app valida o mesmo limite em src/lib/aprovacao/limites.ts.)

alter table public.approval_events
  drop constraint if exists approval_events_comment_check;

alter table public.approval_events
  add constraint approval_events_comment_tamanho
    check (comment is null or char_length(comment) <= 10000);

import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { comoServidor, comoSuperusuario, comoUsuario, criarBanco, criarUsuario, hashFalso } from "./helpers";

// Pedidos de ajuste podem ter até 10.000 caracteres (antes eram 2.000).

const HASH = hashFalso("c1");
let db: PGlite;
let posts: string[];

async function pedirAjuste(post: string, comentario: string) {
  await comoServidor(db);
  return db.query("select * from public.register_approval($1, $2, 'changes_requested', $3, null)", [
    HASH,
    post,
    comentario,
  ]);
}

beforeAll(async () => {
  db = await criarBanco();
  const ana = await criarUsuario(db, "ana@exemplo.com", "Ana");
  await comoUsuario(db, ana);
  const { rows } = await db.query<{ id: string }>("insert into public.clients (name) values ('Padaria') returning id");
  const cliente = rows[0].id;
  posts = [];
  for (let i = 0; i < 3; i++) {
    const id = crypto.randomUUID();
    await db.query("select public.create_post($1, $2, 'Legenda', null, $3)", [
      id,
      cliente,
      JSON.stringify([{ media_type: "image", storage_path: `${ana}/${cliente}/${id}/0.jpg` }]),
    ]);
    posts.push(id);
  }
  await db.query("select public.create_approval_link($1, $2)", [cliente, HASH]);
});

describe("comentário do pedido de ajuste", () => {
  it("aceita bem mais que 2.000 caracteres", async () => {
    await pedirAjuste(posts[0], "a".repeat(5000));
    await comoSuperusuario(db);
    const { rows } = await db.query<{ n: number }>(
      "select char_length(comment) as n from public.approval_events where post_id = $1",
      [posts[0]],
    );
    expect(rows[0].n).toBe(5000);
  });

  it("aceita exatamente 10.000", async () => {
    await expect(pedirAjuste(posts[1], "b".repeat(10_000))).resolves.toBeDefined();
  });

  it("recusa acima de 10.000", async () => {
    await expect(pedirAjuste(posts[2], "c".repeat(10_001))).rejects.toThrow(/approval_events_comment_tamanho/);
  });

  it("o limite antigo de 2.000 não existe mais", async () => {
    await comoSuperusuario(db);
    const { rows } = await db.query<{ conname: string }>(
      "select conname from pg_constraint where conrelid = 'public.approval_events'::regclass and contype = 'c'",
    );
    const nomes = rows.map((r) => r.conname);
    expect(nomes).toContain("approval_events_comment_tamanho");
    expect(nomes).not.toContain("approval_events_comment_check");
  });
});

import { prisma } from "../db/client";
import { chunkText, embed } from "../services/embeddings";

// pgvector's column type isn't representable in Prisma Client, so writes and
// similarity search both drop down to raw SQL.

export async function upsertChunks(
  workflowId: string,
  namespace: string,
  content: string,
  metadata: Record<string, unknown> = {}
) {
  const chunks = chunkText(content);
  const vectors = await embed(chunks);

  const metadataJson = JSON.stringify(metadata);

  for (let i = 0; i < chunks.length; i++) {
    const vectorLiteral = `[${vectors[i].join(",")}]`;
    await prisma.$executeRaw`
      INSERT INTO "VectorChunk" (id, "workflowId", namespace, content, embedding, metadata, "createdAt")
      VALUES (gen_random_uuid(), ${workflowId}, ${namespace}, ${chunks[i]}, ${vectorLiteral}::vector, ${metadataJson}::jsonb, now())
    `;
  }

  return chunks.length;
}

export async function queryChunks(
  workflowId: string,
  namespace: string,
  query: string,
  topK = 4
): Promise<{ content: string; score: number; metadata: unknown }[]> {
  const [queryVector] = await embed([query]);
  const vectorLiteral = `[${queryVector.join(",")}]`;

  const rows = await prisma.$queryRaw<{ content: string; distance: number; metadata: unknown }[]>`
    SELECT content, metadata, embedding <=> ${vectorLiteral}::vector AS distance
    FROM "VectorChunk"
    WHERE "workflowId" = ${workflowId} AND namespace = ${namespace}
    ORDER BY distance ASC
    LIMIT ${topK}
  `;

  return rows.map((r) => ({ content: r.content, score: 1 - r.distance, metadata: r.metadata }));
}

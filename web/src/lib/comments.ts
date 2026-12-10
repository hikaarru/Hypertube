import "server-only";
import { sql } from "./db";
import { avatarUrl } from "./upload";

export type CommentJson = {
  id: string;
  comment: string;
  username: string;
  author_id: string;
  author_picture_url: string | null;
  movie_id: string;
  date: string;
  updated_at: string;
};

type Row = {
  id: string;
  body: string;
  username: string;
  user_id: string;
  avatar_path: string | null;
  movie_id: string;
  created_at: Date;
  updated_at: Date;
};

const toJson = (r: Row): CommentJson => ({
  id: r.id,
  comment: r.body,
  username: r.username,
  author_id: r.user_id,
  author_picture_url: avatarUrl(r.avatar_path),
  movie_id: r.movie_id,
  date: r.created_at.toISOString(),
  updated_at: r.updated_at.toISOString(),
});

const SELECT = sql`SELECT c.id, c.body, c.user_id, c.movie_id, c.created_at, c.updated_at, u.username, u.avatar_path
                   FROM comments c JOIN users u ON u.id = c.user_id`;

export async function latestComments(limit = 50): Promise<CommentJson[]> {
  return (await sql<Row[]>`${SELECT} ORDER BY c.created_at DESC LIMIT ${limit}`).map(toJson);
}

export async function movieComments(movieId: string): Promise<CommentJson[]> {
  return (await sql<Row[]>`${SELECT} WHERE c.movie_id = ${movieId} ORDER BY c.created_at DESC LIMIT 200`).map(toJson);
}

export async function getComment(id: string): Promise<CommentJson | null> {
  const rows = await sql<Row[]>`${SELECT} WHERE c.id = ${id}`;
  return rows[0] ? toJson(rows[0]) : null;
}

export async function createComment(userId: string, movieId: string, body: string): Promise<CommentJson> {
  const rows = await sql<{ id: string }[]>`
    INSERT INTO comments (user_id, movie_id, body) VALUES (${userId}, ${movieId}, ${body}) RETURNING id`;
  return (await getComment(rows[0]!.id))!;
}

export async function updateComment(id: string, body: string): Promise<CommentJson> {
  await sql`UPDATE comments SET body = ${body}, updated_at = now() WHERE id = ${id}`;
  return (await getComment(id))!;
}

export async function deleteComment(id: string): Promise<void> {
  await sql`DELETE FROM comments WHERE id = ${id}`;
}

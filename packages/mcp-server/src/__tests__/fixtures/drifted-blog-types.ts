export enum Role {
  USER = "USER",
  ADMIN = "ADMIN",
  // MODERATOR is missing — drift from DB enum
}

export interface User {
  id: number;
  // email is missing — drift from DB/API
  name: string;
  avatar: string; // extra field not in DB or API
  role: Role;
}

export interface Post {
  id: number;
  title: string;
  content: string | null;
  published: boolean;
  authorId: number;
  tags: string[];
  scores: Array<number>;
  nullableTags: (string | null)[];
}

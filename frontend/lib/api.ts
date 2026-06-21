export const API_BASE = (process.env.NEXT_PUBLIC_API_BASE ?? "").replace(/\/$/, "");

export function apiUrl(path: string): string {
  if (!API_BASE) {
    throw new Error("NEXT_PUBLIC_API_BASE is not configured.");
  }
  return `${API_BASE}${path}`;
}

export type Suggestion = {
  value: string;
  score: number;
};

export type HistoryItem = {
  id: number;
  text: string;
  created_at: string;
};

export type PhraseItem = {
  id: number;
  phrase: string;
  usage_count: number;
  last_used: string;
};

export type LearnAslItem = {
  id: number;
  category: string;
  label: string;
  meaning: string;
  description: string;
  image_path?: string | null;
};

export async function getSuggestions(currentWord: string, sentence: string, limit = 8): Promise<Suggestion[]> {
  if (!currentWord.trim() && !sentence.trim()) return [];
  const response = await fetch(apiUrl("/suggest-word"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: currentWord || sentence, current_word: currentWord, sentence, limit }),
  });
  if (!response.ok) return [];
  const data = await response.json();
  return data.suggestions ?? [];
}

export async function saveHistory(text: string) {
  await fetch(apiUrl("/history"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
}

export async function fetchHistory(): Promise<HistoryItem[]> {
  const response = await fetch(apiUrl("/history"), { cache: "no-store" });
  if (!response.ok) return [];
  return response.json();
}

export async function deleteHistory(id: number) {
  await fetch(apiUrl(`/history/${id}`), { method: "DELETE" });
}

export async function clearHistory() {
  await fetch(apiUrl("/history"), { method: "DELETE" });
}

export async function fetchLearnedPhrases(): Promise<PhraseItem[]> {
  const response = await fetch(apiUrl("/learned-phrases"), { cache: "no-store" });
  if (!response.ok) return [];
  return response.json();
}

export async function fetchLearnAsl(): Promise<LearnAslItem[]> {
  const response = await fetch(apiUrl("/learn-asl"), { cache: "no-store" });
  if (!response.ok) return [];
  return response.json();
}

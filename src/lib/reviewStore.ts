import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReviewInsights, ReviewSnapshot } from "./review";

/** Saves a period's review (one row per user and period: a second save replaces it). */
export async function saveReview(sb: SupabaseClient, userId: string, snapshot: ReviewSnapshot, insights: ReviewInsights) {
  const { error } = await sb.from("reviews").upsert(
    {
      user_id: userId,
      period_type: snapshot.type,
      period_key: snapshot.key,
      auto_snapshot: snapshot,
      insights,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,period_type,period_key" },
  );
  return !error;
}

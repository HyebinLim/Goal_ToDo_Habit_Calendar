import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReviewInsights, ReviewSnapshot, ReviewType } from "./review";

/**
 * Saves a period's review, one row per user and period. A period still going is replaced on
 * every save; once it has ended (`ended`), the first saved copy stays as the record and later
 * saves leave it alone — unless `finalize`, the one last write just after the period ends.
 */
export async function saveReview(
  sb: SupabaseClient,
  userId: string,
  snapshot: ReviewSnapshot,
  insights: ReviewInsights,
  opts: { ended: boolean; finalize?: boolean },
) {
  const { error } = await sb.from("reviews").upsert(
    {
      user_id: userId,
      period_type: snapshot.type,
      period_key: snapshot.key,
      auto_snapshot: snapshot,
      insights,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,period_type,period_key", ignoreDuplicates: opts.ended && !opts.finalize },
  );
  return !error;
}

/** The saved review of a period, or null (none yet, or the table isn't there). */
export async function loadReview(
  sb: SupabaseClient,
  type: ReviewType,
  key: string,
): Promise<{ snapshot: ReviewSnapshot; insights: ReviewInsights } | null> {
  const { data, error } = await sb
    .from("reviews")
    .select("auto_snapshot,insights")
    .eq("period_type", type)
    .eq("period_key", key)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as { auto_snapshot: ReviewSnapshot; insights: ReviewInsights };
  return row.auto_snapshot?.version === 1 && row.insights?.version === 1 ? { snapshot: row.auto_snapshot, insights: row.insights } : null;
}

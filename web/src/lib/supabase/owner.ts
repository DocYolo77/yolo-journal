import type { User } from "@supabase/supabase-js";

// The journal has exactly one reader. A valid login alone is not enough: the
// account must carry this flag in app_metadata, which only the database side
// can write (migration 20261223000000_journal_owner) and no user can set for
// himself. Without the flag an account is treated like a signed-out visitor.
export function isOwner(user: Pick<User, "app_metadata"> | null | undefined): boolean {
  return user?.app_metadata?.journal_owner === true;
}

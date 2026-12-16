# Daily Review v3

The existing single-user journal and server-only Supabase admin connection remain in place. All authenticated users of this installation share one journal. Restrict sign-in to the owner. Never connect an open-signup instance to a brokerage account.

## Preview checklist

1. Use an isolated Supabase preview branch with the existing schema, auth and sample journal. Point Vercel Preview at it via NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SECRET_KEY. Never point preview at production. Apply supabase/migrations/20261216000000_daily_v3.sql there before editing. Old text columns, watchlists, guardrails and cards are retained. The migration adds nullable text columns and a private executions table. Do not apply to production until approved.
2. Configure MASSIVE_API_KEY server-side for unadjusted daily and five-minute US equity aggregates. A missing entitlement shows an empty state. Intraday VWAP starts at 09:30 New York time and uses bar VWAP where supplied, otherwise typical price. Intraday includes extended hours. Replay markers appear at the containing candle. The chart uses the day's grouped order fills, not hypothetical stops.
3. For automatic read-only sync set IBKR_FLEX_TOKEN and IBKR_FLEX_TRADES_QUERY_ID server-side. Configure a single live account, XML, execution-level USD stock trades, UTC dateTime formatted yyyyMMdd;HHmmss, signed commissions. Include assetCategory, currency, symbol, ibOrderID, ibExecID (or execID/tradeID), quantity, buySell, tradePrice (or price), ibCommission (or commission), openCloseIndicator (O/C). Use one consistent execution ID type. No orders are sent. The client comes from the pre-v2 repository. Report generation may lag or time out. Reload or use the manual refresh button. Server requests page through stored executions. Set Supabase API max rows to at least 500.
4. Backfill overlapping report windows starting from a flat account before evaluating traction. The report must cover all prior lots. Closing rows without a matching lot are flagged. Missing history can still bias partial classifications. Mark documented accidental executions ignored=true in journal_executions by execution ID. They stay in the timeline. Do not mix paper or other accounts. Reconcile cancellations and corrections manually. No live positions or unrealized P&L feed.
5. Check an existing date and a new date. Wait for save confirmation before switching dates or exporting. Verify online edits after reload, PDF, JSON and Markdown, plus Flex counts and timestamps against statements. The PDF retains the existing watchlist charts and adds textual review and broker summaries. The interactive replay lives in the Charts tab. Coaching is a separate manual field.
6. From web run npm ci, npx next typegen, npx tsc --noEmit, npm run lint, npm run build. Run node --experimental-strip-types --test tests/*.mjs with Node 24. Tests use an external private fixture if REVIEW_FIXTURE is supplied. Never commit journal data.

## Rollback

Revert application changes while leaving the additive schema intact. No data deletion required.


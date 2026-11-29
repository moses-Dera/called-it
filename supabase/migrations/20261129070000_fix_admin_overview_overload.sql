-- Fix admin_overview: drop the no-args overload that conflicts with the (int,int) default-args version.
-- Merge the extra columns (wallets_created, verified_backups, total_fees) into the paginated signature.

-- Drop the conflicting no-args overload
drop function if exists public.admin_overview();

-- Replace the paginated version with the merged columns
create or replace function public.admin_overview(
  p_w_limit int default 50,
  p_w_offset int default 0
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_admin();
  return jsonb_build_object(
    'players', (select count(*) from public.profiles),
    'wallets_created', (select count(distinct user_id) from public.wallet_backups),
    'verified_backups', (select count(distinct user_id) from public.wallet_backups where backup_verified),
    'seals', (select count(*) from public.seals),
    'ranked_points', (select coalesce(sum(points), 0) from public.rewards where verified),
    'requested_zec', (select coalesce(sum(amount), 0) from public.withdrawals where status = 'requested'),
    'total_fees', (select coalesce(sum(fee_amount), 0) from public.withdrawals where status <> 'rejected'),
    'withdrawals', (select coalesce(jsonb_agg(w order by w.created_at desc), '[]'::jsonb) from (
        select w.id, w.address, w.amount, w.fee_amount, w.status, w.txid, w.created_at,
               coalesce(nullif(p.name, ''), 'Player') as name
        from public.withdrawals w left join public.profiles p on p.id = w.user_id
        order by w.created_at desc
        limit least(p_w_limit, 200)
        offset greatest(p_w_offset, 0)) w),
    'total_withdrawals', (select count(*) from public.withdrawals)
  );
end $$;

revoke all on function public.admin_overview(int, int) from public, anon;
grant execute on function public.admin_overview(int, int) to authenticated;

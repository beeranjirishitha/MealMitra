-- MealMitra Batch 1: expose donation image object paths to verified NGO listings.
-- The bucket remains private. Clients must request signed URLs through Storage,
-- where the existing storage.objects SELECT policy is still enforced.
drop function if exists public.list_available_donations();

create function public.list_available_donations()
returns table (
  id uuid,
  title text,
  description text,
  category text,
  dietary_type text,
  estimated_servings integer,
  allergens text[],
  prepared_at timestamptz,
  best_before timestamptz,
  storage_requirements text,
  packaging_condition text,
  available_from timestamptz,
  available_until timestamptz,
  workflow_status text,
  pickup_latitude double precision,
  pickup_longitude double precision,
  donation_items jsonb,
  created_at timestamptz,
  image_paths text[]
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null
    or not exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'ngo' and p.is_active
    )
    or not exists (
      select 1
      from public.organization_members om
      join public.organizations o on o.id = om.organization_id
      where om.user_id = auth.uid()
        and o.type = 'ngo'
        and o.is_active
        and o.verification_status = 'approved'
    )
  then
    raise exception 'active verified NGO membership required' using errcode = '42501';
  end if;

  return query
  select
    d.id,
    d.title,
    d.description,
    d.category,
    d.dietary_type,
    d.estimated_servings,
    d.allergens,
    d.prepared_at,
    d.best_before,
    d.storage_requirements,
    d.packaging_condition,
    d.available_from,
    d.available_until,
    d.workflow_status,
    round(d.pickup_latitude::numeric, 3)::double precision,
    round(d.pickup_longitude::numeric, 3)::double precision,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'item_name', i.item_name,
        'quantity', i.quantity,
        'unit', i.unit,
        'category', i.category,
        'dietary_type', i.dietary_type
      ) order by i.created_at)
      from public.donation_items i
      where i.donation_id = d.id
    ), '[]'::jsonb),
    d.created_at,
    coalesce(d.image_paths, '{}'::text[])
  from public.food_donations d
  where d.status = 'available'
    and d.workflow_status = 'available'
    and d.available_from <= now()
    and d.available_until > now()
    and (d.best_before is null or d.best_before > now())
    and d.safety_declaration = true
    and d.prepared_at is not null
    and d.packaging_condition is not null
  order by d.available_until asc;
end;
$$;

revoke all on function public.list_available_donations() from public, anon;
grant execute on function public.list_available_donations() to authenticated;

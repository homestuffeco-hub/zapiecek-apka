-- 0086_performance_hints.sql - the two kinds of hints the Supabase performance advisor kept showing (audit of 18.12.2026, "small items").
--   1. auth_rls_initplan: 13 policies call auth.uid() for every row. Wrapped in (select auth.uid()) the planner evaluates it once
--      per statement. Same rows allowed and refused as before: only the form changes. alter policy keeps the command and roles.
--   2. unindexed_foreign_keys: 67 single-column foreign keys without an index. An index on each one speeds up joins and the checks
--      Postgres runs when a parent row is deleted or its key changes. Tables are small today, so this is cheap either way.
-- Nothing about the data, the API or the apps changes. Older apps work as before.

-- =====================================================================
-- 1. Policies: auth.uid() evaluated once per statement
alter policy own_items on booking_items using (exists (select 1 from bookings b where b.id = booking_items.booking_id and b.client_id = (select auth.uid())));
alter policy own_bookings on bookings using (client_id = (select auth.uid()));
alter policy own_health on client_health_notes using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter policy own_consents on consents using (user_id = (select auth.uid()));
alter policy own_consents_ins on consents with check (user_id = (select auth.uid()));
alter policy own_feedback on feedback
  using (client_id = (select auth.uid()))
  with check (client_id = (select auth.uid())
              and (booking_id is null or exists (select 1 from bookings b where b.id = feedback.booking_id and b.client_id = (select auth.uid()))));
alter policy own_loyalty on loyalty_events using (client_id = (select auth.uid()));
alter policy own_prefs on notification_preferences using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter policy own_notifications on notifications using (user_id = (select auth.uid()));
alter policy own_profile on profiles using (id = (select auth.uid()));
alter policy own_inbox on push_messages using (user_id = (select auth.uid()));
alter policy own_push on push_tokens using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter policy own_waitlist on waitlist using (client_id = (select auth.uid())) with check (client_id = (select auth.uid()));

-- =====================================================================
-- 2. Indexes on foreign keys (one per key, name = table_column_idx)
create index if not exists addons_location_id_idx on addons (location_id);
create index if not exists availability_exceptions_resource_id_idx on availability_exceptions (resource_id);
create index if not exists availability_rules_provider_id_idx on availability_rules (provider_id);
create index if not exists availability_rules_resource_id_idx on availability_rules (resource_id);
create index if not exists booking_items_addon_id_idx on booking_items (addon_id);
create index if not exists booking_items_service_id_idx on booking_items (service_id);
create index if not exists booking_items_variant_id_idx on booking_items (variant_id);
create index if not exists bookings_settled_by_idx on bookings (settled_by);
create index if not exists calendar_connections_provider_id_idx on calendar_connections (provider_id);
create index if not exists calendar_connections_resource_id_idx on calendar_connections (resource_id);
create index if not exists calendar_event_links_connection_id_idx on calendar_event_links (connection_id);
create index if not exists consents_user_id_idx on consents (user_id);
create index if not exists dukat_entries_created_by_idx on dukat_entries (created_by);
create index if not exists dukat_entries_location_id_idx on dukat_entries (location_id);
create index if not exists dukat_entries_provider_id_idx on dukat_entries (provider_id);
create index if not exists dukat_spend_parts_earn_id_idx on dukat_spend_parts (earn_id);
create index if not exists education_articles_location_id_idx on education_articles (location_id);
create index if not exists feedback_booking_id_idx on feedback (booking_id);
create index if not exists feedback_client_id_idx on feedback (client_id);
create index if not exists forum_mutes_muted_id_idx on forum_mutes (muted_id);
create index if not exists forum_reports_post_id_idx on forum_reports (post_id);
create index if not exists forum_reports_topic_id_idx on forum_reports (topic_id);
create index if not exists loyalty_campaigns_provider_id_idx on loyalty_campaigns (provider_id);
create index if not exists loyalty_events_booking_id_idx on loyalty_events (booking_id);
create index if not exists loyalty_events_client_id_idx on loyalty_events (client_id);
create index if not exists loyalty_stamps_location_id_idx on loyalty_stamps (location_id);
create index if not exists loyalty_stamps_provider_id_idx on loyalty_stamps (provider_id);
create index if not exists loyalty_stamps_reward_voucher_id_idx on loyalty_stamps (reward_voucher_id);
create index if not exists notifications_user_id_idx on notifications (user_id);
create index if not exists pass_offers_provider_id_idx on pass_offers (provider_id);
create index if not exists pass_offers_service_id_idx on pass_offers (service_id);
create index if not exists pass_offers_variant_id_idx on pass_offers (variant_id);
create index if not exists pass_uses_created_by_idx on pass_uses (created_by);
create index if not exists passes_created_by_idx on passes (created_by);
create index if not exists passes_offer_id_idx on passes (offer_id);
create index if not exists passes_provider_id_idx on passes (provider_id);
create index if not exists passes_service_id_idx on passes (service_id);
create index if not exists passes_variant_id_idx on passes (variant_id);
create index if not exists profiles_referred_by_idx on profiles (referred_by);
create index if not exists promotions_location_id_idx on promotions (location_id);
create index if not exists promotions_service_id_idx on promotions (service_id);
create index if not exists promotions_variant_id_idx on promotions (variant_id);
create index if not exists provider_variant_prices_variant_id_idx on provider_variant_prices (variant_id);
create index if not exists providers_location_id_idx on providers (location_id);
create index if not exists push_campaigns_created_by_idx on push_campaigns (created_by);
create index if not exists push_campaigns_location_id_idx on push_campaigns (location_id);
create index if not exists resources_location_id_idx on resources (location_id);
create index if not exists resources_parent_id_idx on resources (parent_id);
create index if not exists service_addons_addon_id_idx on service_addons (addon_id);
create index if not exists service_providers_provider_id_idx on service_providers (provider_id);
create index if not exists service_resources_resource_id_idx on service_resources (resource_id);
create index if not exists service_variants_provider_id_idx on service_variants (provider_id);
create index if not exists services_category_id_idx on services (category_id);
create index if not exists sessions_host_provider_id_idx on sessions (host_provider_id);
create index if not exists sessions_resource_id_idx on sessions (resource_id);
create index if not exists tasks_owner_id_idx on tasks (owner_id);
create index if not exists tasks_related_session_id_idx on tasks (related_session_id);
create index if not exists venue_inquiries_booking_id_idx on venue_inquiries (booking_id);
create index if not exists voucher_offers_service_id_idx on voucher_offers (service_id);
create index if not exists voucher_offers_variant_id_idx on voucher_offers (variant_id);
create index if not exists voucher_redemptions_booking_id_idx on voucher_redemptions (booking_id);
create index if not exists voucher_redemptions_created_by_idx on voucher_redemptions (created_by);
create index if not exists vouchers_created_by_idx on vouchers (created_by);
create index if not exists vouchers_offer_id_idx on vouchers (offer_id);
create index if not exists vouchers_service_id_idx on vouchers (service_id);
create index if not exists vouchers_variant_id_idx on vouchers (variant_id);
create index if not exists waitlist_service_id_idx on waitlist (service_id);

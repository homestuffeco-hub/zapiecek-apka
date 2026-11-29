-- 0014: dziennik partii wysłanych do Expo — podgląd tylko dla właściciela (zapisują wyłącznie funkcje bazy).
create policy admin_read on push_requests for select using (is_admin());

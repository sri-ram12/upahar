-- UPAHAR Supabase Row Level Security (RLS) Hardening Script
-- Locks down direct PostgREST access (anon/authenticated) while allowing
-- the centralized Express + Prisma backend to operate normally.

ALTER TABLE "AdminUser" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CustomerUser" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CustomerAddress" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DeliveryAgent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Order" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrderItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FoodItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Category" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Coupon" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RestaurantSetting" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SubsiteConfig" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "GalleryImage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ContactMessage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentTransaction" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentAuditLog" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deny_direct_postgrest_AdminUser" ON "AdminUser";
CREATE POLICY "deny_direct_postgrest_AdminUser" ON "AdminUser" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny_direct_postgrest_CustomerUser" ON "CustomerUser";
CREATE POLICY "deny_direct_postgrest_CustomerUser" ON "CustomerUser" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny_direct_postgrest_CustomerAddress" ON "CustomerAddress";
CREATE POLICY "deny_direct_postgrest_CustomerAddress" ON "CustomerAddress" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny_direct_postgrest_DeliveryAgent" ON "DeliveryAgent";
CREATE POLICY "deny_direct_postgrest_DeliveryAgent" ON "DeliveryAgent" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny_direct_postgrest_Order" ON "Order";
CREATE POLICY "deny_direct_postgrest_Order" ON "Order" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny_direct_postgrest_OrderItem" ON "OrderItem";
CREATE POLICY "deny_direct_postgrest_OrderItem" ON "OrderItem" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny_direct_postgrest_Coupon" ON "Coupon";
CREATE POLICY "deny_direct_postgrest_Coupon" ON "Coupon" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny_direct_postgrest_ContactMessage" ON "ContactMessage";
CREATE POLICY "deny_direct_postgrest_ContactMessage" ON "ContactMessage" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny_direct_postgrest_PaymentTransaction" ON "PaymentTransaction";
CREATE POLICY "deny_direct_postgrest_PaymentTransaction" ON "PaymentTransaction" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny_direct_postgrest_PaymentAuditLog" ON "PaymentAuditLog";
CREATE POLICY "deny_direct_postgrest_PaymentAuditLog" ON "PaymentAuditLog" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "public_read_FoodItem" ON "FoodItem";
CREATE POLICY "public_read_FoodItem" ON "FoodItem" FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "public_read_Category" ON "Category";
CREATE POLICY "public_read_Category" ON "Category" FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "public_read_RestaurantSetting" ON "RestaurantSetting";
CREATE POLICY "public_read_RestaurantSetting" ON "RestaurantSetting" FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "public_read_SubsiteConfig" ON "SubsiteConfig";
CREATE POLICY "public_read_SubsiteConfig" ON "SubsiteConfig" FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "public_read_GalleryImage" ON "GalleryImage";
CREATE POLICY "public_read_GalleryImage" ON "GalleryImage" FOR SELECT TO anon, authenticated USING (true);

-- Which side of the app sees a banner. Existing banners keep showing to everyone.
ALTER TABLE "banners" ADD COLUMN "app_audience" VARCHAR(10) NOT NULL DEFAULT 'all';

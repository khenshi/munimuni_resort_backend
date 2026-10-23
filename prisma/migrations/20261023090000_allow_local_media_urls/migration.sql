ALTER TABLE "package_images"
  DROP CONSTRAINT "package_images_secure_url_https",
  ADD CONSTRAINT "package_images_secure_url_supported"
    CHECK (
      "secure_url" LIKE 'https://%'
      OR "secure_url" LIKE 'http://localhost/%'
      OR "secure_url" LIKE 'http://localhost:%'
      OR "secure_url" LIKE 'http://127.0.0.1/%'
      OR "secure_url" LIKE 'http://127.0.0.1:%'
      OR "secure_url" LIKE 'http://[::1]/%'
      OR "secure_url" LIKE 'http://[::1]:%'
    );

ALTER TABLE "accommodation_type_images"
  DROP CONSTRAINT "accommodation_type_images_secure_url_https",
  ADD CONSTRAINT "accommodation_type_images_secure_url_supported"
    CHECK (
      "secure_url" LIKE 'https://%'
      OR "secure_url" LIKE 'http://localhost/%'
      OR "secure_url" LIKE 'http://localhost:%'
      OR "secure_url" LIKE 'http://127.0.0.1/%'
      OR "secure_url" LIKE 'http://127.0.0.1:%'
      OR "secure_url" LIKE 'http://[::1]/%'
      OR "secure_url" LIKE 'http://[::1]:%'
    );

ALTER TABLE "equipment_type_images"
  DROP CONSTRAINT "equipment_type_images_secure_url_https",
  ADD CONSTRAINT "equipment_type_images_secure_url_supported"
    CHECK (
      "secure_url" LIKE 'https://%'
      OR "secure_url" LIKE 'http://localhost/%'
      OR "secure_url" LIKE 'http://localhost:%'
      OR "secure_url" LIKE 'http://127.0.0.1/%'
      OR "secure_url" LIKE 'http://127.0.0.1:%'
      OR "secure_url" LIKE 'http://[::1]/%'
      OR "secure_url" LIKE 'http://[::1]:%'
    );

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from '../src/app.module';
import {
  ACCOMMODATION_TYPE_EXAMPLE,
  AUTH_RESPONSE_EXAMPLE,
  EQUIPMENT_TYPE_EXAMPLE,
  EQUIPMENT_ASSET_EXAMPLE,
  PACKAGE_IMAGE_EXAMPLE,
  PACKAGE_EXAMPLE,
  PUBLIC_PACKAGE_EXAMPLE,
} from '../src/common/http/swagger-success.examples';
import {
  PACKAGE_AVAILABILITY_EXAMPLE,
  PUBLIC_RESERVATION_EXAMPLE,
  STAFF_RESERVATION_EXAMPLE,
} from '../src/reservations/reservations.examples';

type SwaggerResponse = {
  content?: Record<
    string,
    {
      examples?: Record<string, { value?: unknown }>;
      schema?: unknown;
    }
  >;
};

type SwaggerOperation = {
  responses?: Record<string, SwaggerResponse>;
};

describe('Swagger success examples (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
  });

  it('preserves response schemas and adds realistic examples', () => {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('Test API').build(),
    );
    const paths = document.paths as unknown as Record<
      string,
      Record<string, SwaggerOperation>
    >;

    const login =
      paths['/api/v1/auth/login']?.post?.responses?.['200']?.content?.[
        'application/json'
      ];
    const createdUser =
      paths['/api/v1/users']?.post?.responses?.['201']?.content?.[
        'application/json'
      ];
    const auditLogs =
      paths['/api/v1/audit-logs']?.get?.responses?.['200']?.content?.[
        'application/json'
      ];
    const accommodationType =
      paths['/api/v1/accommodation-types/{id}']?.get?.responses?.['200']
        ?.content?.['application/json'];
    const packageDetails =
      paths['/api/v1/packages/{id}']?.get?.responses?.['200']?.content?.[
        'application/json'
      ];
    const uploadedPackageImage =
      paths['/api/v1/packages/{id}/images']?.post?.responses?.['201']
        ?.content?.['application/json'];
    const equipmentType =
      paths['/api/v1/equipment-types/{id}']?.get?.responses?.['200']?.content?.[
        'application/json'
      ];
    const equipmentAsset =
      paths['/api/v1/equipment-assets/{id}']?.get?.responses?.['200']
        ?.content?.['application/json'];
    const publicPackageDetails =
      paths['/api/v1/public/packages/{slug}']?.get?.responses?.['200']
        ?.content?.['application/json'];
    const logout = paths['/api/v1/auth/logout']?.post?.responses?.['204'];
    const availability =
      paths['/api/v1/public/packages/{slug}/availability']?.get?.responses?.[
        '200'
      ]?.content?.['application/json'];
    const publicReservation =
      paths['/api/v1/public/reservations']?.post?.responses?.['201']?.content?.[
        'application/json'
      ];
    const staffReservation =
      paths['/api/v1/reservations/{id}']?.get?.responses?.['200']?.content?.[
        'application/json'
      ];

    expect(login?.schema).toBeDefined();
    expect(login?.examples?.success?.value).toEqual(AUTH_RESPONSE_EXAMPLE);
    expect(createdUser?.schema).toBeDefined();
    expect(createdUser?.examples?.success?.value).toBeDefined();
    expect(auditLogs?.schema).toBeDefined();
    expect(auditLogs?.examples?.success?.value).toBeDefined();
    expect(accommodationType?.schema).toBeDefined();
    expect(accommodationType?.examples?.success?.value).toEqual(
      ACCOMMODATION_TYPE_EXAMPLE,
    );
    expect(packageDetails?.schema).toBeDefined();
    expect(packageDetails?.examples?.success?.value).toEqual(PACKAGE_EXAMPLE);
    expect(uploadedPackageImage?.schema).toBeDefined();
    expect(uploadedPackageImage?.examples?.success?.value).toEqual(
      PACKAGE_IMAGE_EXAMPLE,
    );
    expect(equipmentType?.schema).toBeDefined();
    expect(equipmentType?.examples?.success?.value).toEqual(
      EQUIPMENT_TYPE_EXAMPLE,
    );
    expect(equipmentAsset?.schema).toBeDefined();
    expect(equipmentAsset?.examples?.success?.value).toEqual(
      EQUIPMENT_ASSET_EXAMPLE,
    );
    expect(publicPackageDetails?.schema).toBeDefined();
    expect(publicPackageDetails?.examples?.success?.value).toEqual(
      PUBLIC_PACKAGE_EXAMPLE,
    );
    expect(logout?.content).toBeUndefined();
    expect(availability?.schema).toBeDefined();
    expect(availability?.examples?.success?.value).toEqual(
      PACKAGE_AVAILABILITY_EXAMPLE,
    );
    expect(publicReservation?.schema).toBeDefined();
    expect(publicReservation?.examples?.success?.value).toEqual(
      PUBLIC_RESERVATION_EXAMPLE,
    );
    expect(staffReservation?.schema).toBeDefined();
    expect(staffReservation?.examples?.success?.value).toEqual(
      STAFF_RESERVATION_EXAMPLE,
    );
  });

  afterAll(async () => app.close());
});

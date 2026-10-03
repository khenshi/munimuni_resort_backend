import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from '../src/app.module';
import {
  ACCOMMODATION_TYPE_IMAGE_EXAMPLE,
  ACCOMMODATION_TYPE_IMAGE_LIST_EXAMPLE,
  ACCOMMODATION_TYPE_EXAMPLE,
  AUTH_RESPONSE_EXAMPLE,
  EQUIPMENT_ASSET_EXAMPLE,
  EQUIPMENT_TYPE_EXAMPLE,
  EQUIPMENT_TYPE_IMAGE_EXAMPLE,
  EQUIPMENT_TYPE_IMAGE_LIST_EXAMPLE,
  GUEST_PROFILE_DETAIL_EXAMPLE,
  PACKAGE_IMAGE_EXAMPLE,
  PACKAGE_IMAGE_LIST_EXAMPLE,
  PACKAGE_EXAMPLE,
  PUBLIC_PACKAGE_EXAMPLE,
} from '../src/common/http/swagger-success.examples';
import {
  PACKAGE_AVAILABILITY_EXAMPLE,
  PUBLIC_RESERVATION_EXAMPLE,
  STAFF_RESERVATION_EXAMPLE,
  OCCUPANT_REGISTRATION_EXAMPLE,
} from '../src/reservations/reservations.examples';
import { PAYMENT_HISTORY_EXAMPLE } from '../src/payments/payments.examples';
import { PAYMENT_SUBMISSION_EXAMPLE } from '../src/payments/payment-submissions.examples';
import { PAYMENT_SUBMISSION_REVIEW_EXAMPLE } from '../src/payments/payment-submission-review.examples';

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

describe('Swagger response examples (e2e)', () => {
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
    for (const path of [
      '/api/v1/public/reservations',
      '/api/v1/reservations',
    ]) {
      expect(paths[path]?.post?.deprecated).toBe(true);
      expect(paths[path]?.post?.responses?.['410']).toBeDefined();
      expect(paths[path]?.post?.responses?.['201']).toBeUndefined();
    }
    const publicReservation =
      paths['/api/v1/public/reservations/lookup']?.post?.responses?.['200']
        ?.content?.['application/json'];
    const staffReservation =
      paths['/api/v1/reservations/{id}']?.get?.responses?.['200']?.content?.[
        'application/json'
      ];
    const paymentDeadlineExtension =
      paths['/api/v1/reservations/{id}/payment-deadline']?.post?.responses?.[
        '200'
      ]?.content?.['application/json'];
    const guestProfile =
      paths['/api/v1/guests/{id}']?.get?.responses?.['200']?.content?.[
        'application/json'
      ];
    const occupantRegistration =
      paths['/api/v1/reservations/{id}/occupants']?.get?.responses?.['200']
        ?.content?.['application/json'];
    const publicOccupantRegistration =
      paths['/api/v1/public/reservations/occupants/lookup']?.post?.responses?.[
        '200'
      ]?.content?.['application/json'];
    const paymentHistory =
      paths['/api/v1/reservations/{id}/payments']?.get?.responses?.['200']
        ?.content?.['application/json'];
    const refundPayment =
      paths['/api/v1/payments/{id}/refunds']?.post?.responses?.['201']
        ?.content?.['application/json'];
    const paymentSubmission =
      paths['/api/v1/public/reservations/payment-submissions']?.post
        ?.responses?.['201']?.content?.['application/json'];
    const paymentSubmissionReview =
      paths['/api/v1/payment-submissions/{id}']?.get?.responses?.['200']
        ?.content?.['application/json'];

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
    expect(paymentDeadlineExtension?.schema).toBeDefined();
    expect(paymentDeadlineExtension?.examples?.success?.value).toEqual(
      STAFF_RESERVATION_EXAMPLE,
    );
    expect(guestProfile?.schema).toBeDefined();
    expect(guestProfile?.examples?.success?.value).toEqual(
      GUEST_PROFILE_DETAIL_EXAMPLE,
    );
    expect(occupantRegistration?.schema).toBeDefined();
    expect(occupantRegistration?.examples?.success?.value).toEqual(
      OCCUPANT_REGISTRATION_EXAMPLE,
    );
    expect(publicOccupantRegistration?.schema).toBeDefined();
    expect(publicOccupantRegistration?.examples?.success?.value).toEqual(
      OCCUPANT_REGISTRATION_EXAMPLE,
    );
    expect(paymentHistory?.schema).toBeDefined();
    expect(paymentHistory?.examples?.success?.value).toEqual(
      PAYMENT_HISTORY_EXAMPLE,
    );
    expect(refundPayment?.schema).toBeDefined();
    expect(paymentSubmission?.schema).toBeDefined();
    expect(paymentSubmission?.examples?.success?.value).toEqual(
      PAYMENT_SUBMISSION_EXAMPLE,
    );
    expect(paymentSubmissionReview?.schema).toBeDefined();
    expect(paymentSubmissionReview?.examples?.success?.value).toEqual(
      PAYMENT_SUBMISSION_REVIEW_EXAMPLE,
    );

    const imageRoutes = [
      {
        path: '/api/v1/packages/{id}/images',
        image: PACKAGE_IMAGE_EXAMPLE,
        list: PACKAGE_IMAGE_LIST_EXAMPLE,
      },
      {
        path: '/api/v1/accommodation-types/{id}/images',
        image: ACCOMMODATION_TYPE_IMAGE_EXAMPLE,
        list: ACCOMMODATION_TYPE_IMAGE_LIST_EXAMPLE,
      },
      {
        path: '/api/v1/equipment-types/{id}/images',
        image: EQUIPMENT_TYPE_IMAGE_EXAMPLE,
        list: EQUIPMENT_TYPE_IMAGE_LIST_EXAMPLE,
      },
    ];

    for (const route of imageRoutes) {
      const upload =
        paths[route.path]?.post?.responses?.['201']?.content?.[
          'application/json'
        ];
      const reorder =
        paths[`${route.path}/order`]?.put?.responses?.['200']?.content?.[
          'application/json'
        ];

      expect(upload?.schema).toBeDefined();
      expect(upload?.examples?.success?.value).toEqual(route.image);
      expect(reorder?.schema).toBeDefined();
      expect(reorder?.examples?.success?.value).toEqual(route.list);
    }
  });

  it('documents standard and media-provider error bodies', () => {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('Test API').build(),
    );
    const paths = document.paths as unknown as Record<
      string,
      Record<string, SwaggerOperation>
    >;
    const responses =
      paths['/api/v1/packages/{id}/images']?.post?.responses ?? {};
    const validation = responses['400']?.content?.['application/json'];
    const unauthorized = responses['401']?.content?.['application/json'];
    const forbidden = responses['403']?.content?.['application/json'];
    const notFound = responses['404']?.content?.['application/json'];
    const conflict = responses['409']?.content?.['application/json'];
    const providerFailure = responses['502']?.content?.['application/json'];

    for (const response of [
      validation,
      unauthorized,
      forbidden,
      notFound,
      conflict,
      providerFailure,
    ]) {
      expect(response?.schema).toBeDefined();
      expect(response?.examples).toBeDefined();
    }

    expect(validation?.examples?.validation?.value).toEqual({
      statusCode: 400,
      message: 'Request validation failed',
      error: 'Bad Request',
      errors: [
        {
          code: 'invalid_format',
          message: 'Invalid UUID',
          path: ['imageIds', 0],
        },
      ],
    });
    expect(providerFailure?.examples?.error?.value).toEqual({
      statusCode: 502,
      message: 'Media storage upload failed',
      error: 'Bad Gateway',
    });
  });

  it('documents separate recovery routes with matching status codes and schemas', () => {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('Test API').build(),
    );
    const forgot = document.paths['/api/v1/auth/forgot-password'].post!;
    const verify =
      document.paths['/api/v1/auth/verify-password-reset-otp'].post!;
    const reset = document.paths['/api/v1/auth/reset-password'].post!;
    expect(forgot.responses['202']).toBeDefined();
    expect(forgot.responses['200']).toBeUndefined();
    expect(verify.responses['200']).toBeDefined();
    expect(reset.responses['204']).toBeDefined();
    for (const operation of [forgot, verify, reset]) {
      expect(operation.requestBody).toBeDefined();
      for (const status of ['400', '403', '429', '503'])
        expect(operation.responses[status]).toBeDefined();
    }
  });

  afterAll(async () => app.close());
});

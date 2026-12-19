import { INestApplication, ValidationPipe } from '@nestjs/common';

// Shared by main.ts and the tests, so tests run the app exactly as deployed.
export function configureApp(app: INestApplication) {
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // drop properties without validation decorators
      forbidNonWhitelisted: true, // ...and reject requests that send them
      transform: true, // query strings -> numbers, defaults applied
    }),
  );
  app.enableShutdownHooks();
  return app;
}

import {
  NestFactory,
  Reflector
} from '@nestjs/core';
import {
  ValidationPipe,
  ClassSerializerInterceptor,
  Logger
} from '@nestjs/common';
import helmet from 'helmet';
import compression from 'compression';
import { AppModule } from './app.module';
import { setupSwagger } from './config/swagger.config';
import { envConfig } from './config/env.config';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule);

  const port = envConfig.port;

  // Security Middleware
  app.use(helmet());

  // Parse CORS origins safely
  let corsOrigin: boolean | string | string[] = true;
  if (process.env.CORS_ORIGIN) {
    if (process.env.CORS_ORIGIN === '*') {
      corsOrigin = true;
    } else if (process.env.CORS_ORIGIN.startsWith('[')) {
      try {
        const parsed = JSON.parse(process.env.CORS_ORIGIN);
        corsOrigin = parsed.includes('*') ? true : parsed;
      } catch (e) {
        corsOrigin = true;
      }
    } else {
      corsOrigin = process.env.CORS_ORIGIN.split(',');
    }
  }

  app.enableCors({
    origin: corsOrigin,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  // Compression - performance optimization
  app.use(compression());

  // Global Prefix
  app.setGlobalPrefix('api/v1');

  // Validation
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  // Serialization
  app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));

  // Swagger
  setupSwagger(app);

  await app.listen(port);

  logger.log(`Application is running on: http://localhost:${port}/api/v1`);
  logger.log(`Swagger docs available at: http://localhost:${port}/api/docs`);
}

bootstrap();

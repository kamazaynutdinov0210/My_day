import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

/**
 * Parse the TRUST_PROXY setting.
 *
 * Only enable this when the API is reachable exclusively through a reverse
 * proxy (e.g. the Next.js rewrites in docker-compose). Trusting a value that
 * comes from an untrusted client lets that client spoof `X-Forwarded-For` and
 * bypass IP-based rate limiting.
 */
export function parseTrustProxy(value: string | undefined): boolean | number | string {
  if (!value || value === 'false' || value === '0') return false;
  if (value === 'true') return true;
  const hops = Number(value);
  if (Number.isInteger(hops) && hops >= 0) return hops;
  // A subnet/CIDR string is passed through to Express untouched.
  return value;
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const httpAdapter = app.getHttpAdapter();
  httpAdapter.getInstance().set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));
  configureApp(app);

  // Swagger is a development aid; never expose the schema in production.
  if (process.env.NODE_ENV !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('My Day API')
      .setDescription('Backend Core REST API')
      .setVersion('0.1.0')
      .addCookieAuth('my_day_session')
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = Number(process.env.API_PORT ?? 3001);
  // Desktop installs bind loopback only (API_HOST=127.0.0.1); the server
  // deployment keeps the historical 0.0.0.0 default.
  await app.listen(port, process.env.API_HOST || '0.0.0.0');
}

void bootstrap();

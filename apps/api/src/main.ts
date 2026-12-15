import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { parseTrustProxy } from './common/trust-proxy';

export { parseTrustProxy } from './common/trust-proxy';

/**
 * TRUST_PROXY is parsed/validated by parseTrustProxy (common/trust-proxy.ts):
 * only enable it when the API is reachable exclusively through a trusted
 * reverse proxy, and prefer a hop count (TRUST_PROXY=1) over `true`.
 * Trusting a value that comes from an untrusted client lets that client
 * spoof `X-Forwarded-For` and bypass IP-based rate limiting.
 */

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

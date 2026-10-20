import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { CepController } from './cep.controller.js';
import { CepService } from './cep.service.js';

// O módulo diz ao Nest quais peças existem na aplicação.
@Module({
  controllers: [CepController],
  providers: [CepService],
})
class AppModule {}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(process.env.PORT ?? 3000);
}

await bootstrap();

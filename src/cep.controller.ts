import { Controller, Get, Param } from '@nestjs/common';
import { CepService } from './cep.service.js';

@Controller('cep')
export class CepController {
  constructor(private readonly cepService: CepService) {}

  // GET /cep/01001000
  // Sem try/catch: as exceções do Nest (404, 503...) já viram a resposta HTTP certa.
  @Get(':cep')
  buscar(@Param('cep') cep: string) {
    return this.cepService.buscar(cep);
  }
}

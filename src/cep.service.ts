import {
  BadRequestException,
  GatewayTimeoutException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { APIS_DE_CEP } from './apis.js';
import type { ApiDeCep, Endereco } from './apis.js';

// Quanto tempo esperamos cada API antes de desistir dela e tentar a próxima.
const TEMPO_LIMITE_MS = 3000;

@Injectable()
export class CepService {
  private readonly logger = new Logger('CepService');

  // Round-robin: posição da API que vai começar a próxima consulta.
  private proximaPosicao = 0;

  async buscar(
    cepRecebido: string,
  ): Promise<Endereco & { api: string; latenciaMs: number }> {
    // Aceita "01001-000" ou "01001000": fica só com os números.
    const cep = cepRecebido.replace(/\D/g, '');
    if (cep.length !== 8) {
      this.logger.warn(`CEP inválido recebido: "${cepRecebido}"`);
      throw new BadRequestException('CEP inválido. Envie 8 números.');
    }

    const erros: Error[] = [];
    // Motivo e latência de cada API que falhou, para a mensagem de erro.
    const falhas: string[] = [];

    for (const api of this.ordemDasApis()) {
      const inicio = Date.now();
      try {
        const endereco = await this.consultarApi(api, cep);
        const latenciaMs = Date.now() - inicio;
        this.logger.log(`${api.nome} respondeu o CEP ${cep} em ${latenciaMs}ms`);
        return { ...endereco, api: api.nome, latenciaMs };
      } catch (erro: any) {
        // Não desiste: registra o motivo e tenta a próxima API.
        const latenciaMs = Date.now() - inicio;
        this.logger.warn(
          `${api.nome} falhou para o CEP ${cep} em ${latenciaMs}ms: ${erro.message}`,
        );
        erros.push(erro);
        falhas.push(`${erro.message} (${latenciaMs}ms)`);
      }
    }

    // Se chegou aqui, nenhuma API conseguiu devolver o endereço.
    const motivos = falhas.join(' | ');

    // Só dizemos que o CEP não existe se TODAS as APIs confirmaram isso.
    if (erros.every((erro) => erro instanceof NotFoundException)) {
      throw new NotFoundException(`CEP ${cep} não encontrado.`);
    }
    if (erros.every((erro) => erro instanceof GatewayTimeoutException)) {
      throw new GatewayTimeoutException(
        `Todas as APIs demoraram demais: ${motivos}`,
      );
    }
    throw new ServiceUnavailableException(
      `Nenhuma API de CEP respondeu: ${motivos}`,
    );
  }

  // Chama uma API e transforma cada tipo de problema em um erro diferente.
  private async consultarApi(api: ApiDeCep, cep: string): Promise<Endereco> {
    let resposta: Response;
    try {
      resposta = await fetch(api.url(cep), {
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      });
    } catch (erro: any) {
      if (erro.name === 'TimeoutError') {
        throw new GatewayTimeoutException(
          `${api.nome} demorou mais de ${TEMPO_LIMITE_MS}ms`,
        );
      }
      throw new ServiceUnavailableException(`${api.nome} está fora do ar`);
    }

    if (resposta.status === 404) {
      throw new NotFoundException(`${api.nome} não encontrou o CEP`);
    }
    if (!resposta.ok) {
      throw new ServiceUnavailableException(
        `${api.nome} respondeu com erro ${resposta.status}`,
      );
    }

    const endereco = api.converter(await resposta.json());
    if (!endereco) {
      throw new NotFoundException(`${api.nome} não encontrou o CEP`);
    }
    return endereco;
  }

  // Round-robin: cada consulta começa por uma API diferente.
  // 1ª consulta: viacep, brasilapi, awesomeapi, apicep, opencep
  // 2ª consulta: brasilapi, awesomeapi, apicep, opencep, viacep
  // 3ª consulta: awesomeapi, apicep, opencep, viacep, brasilapi
  // ...e assim por diante, voltando ao viacep na 6ª.
  private ordemDasApis(): ApiDeCep[] {
    const inicio = this.proximaPosicao;
    this.proximaPosicao = (this.proximaPosicao + 1) % APIS_DE_CEP.length;
    return [...APIS_DE_CEP.slice(inicio), ...APIS_DE_CEP.slice(0, inicio)];
  }
}

import {
  BadRequestException,
  GatewayTimeoutException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CepService } from './cep.service.js';

// Respostas de exemplo de cada API, para nenhum teste acessar a internet.
const VIACEP = {
  cep: '01001-000',
  logradouro: 'Praça da Sé',
  complemento: 'lado ímpar',
  bairro: 'Sé',
  localidade: 'São Paulo',
  uf: 'SP',
};
const BRASILAPI = {
  cep: '01001000',
  street: 'Praça da Sé',
  neighborhood: 'Sé',
  city: 'São Paulo',
  state: 'SP',
};
const AWESOMEAPI = {
  cep: '01001000',
  address: 'Praça da Sé',
  district: 'Sé',
  city: 'São Paulo',
  state: 'SP',
};

// O que cada API falsa pode fazer.
const respondeCom = (dados: object) => () => Response.json(dados);
const falhaCom = (status: number) => () => new Response(null, { status });
const demoraDemais = () => () => {
  throw new DOMException('demorou demais', 'TimeoutError');
};

// Troca o fetch de verdade por um falso, que responde de acordo com a URL.
function simularApis(
  viacep: () => Response,
  brasilapi: () => Response,
  awesomeapi: () => Response,
) {
  const fetchFalso = vi.fn(async (url: string) => {
    if (url.includes('viacep')) return viacep();
    if (url.includes('brasilapi')) return brasilapi();
    return awesomeapi();
  });
  vi.stubGlobal('fetch', fetchFalso);
  return fetchFalso;
}

beforeAll(() => Logger.overrideLogger(false)); // esconde os logs durante os testes
afterEach(() => vi.unstubAllGlobals());

describe('CepService', () => {
  it('devolve o endereço no formato único e diz qual API respondeu', async () => {
    simularApis(
      respondeCom(VIACEP),
      respondeCom(BRASILAPI),
      respondeCom(AWESOMEAPI),
    );

    const resultado = await new CepService().buscar('01001-000');

    expect(resultado).toEqual({
      cep: '01001000',
      logradouro: 'Praça da Sé',
      complemento: 'lado ímpar',
      bairro: 'Sé',
      cidade: 'São Paulo',
      estado: 'SP',
      api: 'viacep',
      latenciaMs: expect.any(Number),
    });
  });

  it('alterna a API a cada consulta (round-robin)', async () => {
    simularApis(
      respondeCom(VIACEP),
      respondeCom(BRASILAPI),
      respondeCom(AWESOMEAPI),
    );
    const service = new CepService();

    const primeira = await service.buscar('01001000');
    const segunda = await service.buscar('01001000');
    const terceira = await service.buscar('01001000');
    const quarta = await service.buscar('01001000');

    expect(primeira.api).toBe('viacep');
    expect(segunda.api).toBe('brasilapi');
    expect(terceira.api).toBe('awesomeapi');
    expect(quarta.api).toBe('viacep');
  });

  it('tenta a próxima API quando a primeira está fora do ar', async () => {
    simularApis(falhaCom(500), respondeCom(BRASILAPI), respondeCom(AWESOMEAPI));

    const resultado = await new CepService().buscar('01001000');

    expect(resultado.api).toBe('brasilapi');
  });

  it('tenta a próxima API quando a primeira demora demais', async () => {
    simularApis(
      demoraDemais(),
      respondeCom(BRASILAPI),
      respondeCom(AWESOMEAPI),
    );

    const resultado = await new CepService().buscar('01001000');

    expect(resultado.api).toBe('brasilapi');
  });

  it('devolve 404 quando todas as APIs dizem que o CEP não existe', async () => {
    simularApis(respondeCom({ erro: true }), falhaCom(404), falhaCom(404));

    await expect(new CepService().buscar('99999999')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('devolve 503 quando todas as APIs estão fora do ar', async () => {
    simularApis(falhaCom(500), falhaCom(503), falhaCom(500));

    await expect(new CepService().buscar('01001000')).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('devolve 504 quando todas as APIs demoram demais', async () => {
    simularApis(demoraDemais(), demoraDemais(), demoraDemais());

    await expect(new CepService().buscar('01001000')).rejects.toThrow(
      GatewayTimeoutException,
    );
  });

  it('devolve 400 para CEP inválido, sem chamar nenhuma API', async () => {
    const fetchFalso = simularApis(
      respondeCom(VIACEP),
      respondeCom(BRASILAPI),
      respondeCom(AWESOMEAPI),
    );

    await expect(new CepService().buscar('123')).rejects.toThrow(
      BadRequestException,
    );
    expect(fetchFalso).not.toHaveBeenCalled();
  });
});

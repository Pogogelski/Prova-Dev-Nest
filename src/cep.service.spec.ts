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
const APICEP = {
  code: '01001-000',
  state: 'SP',
  city: 'São Paulo',
  district: 'Sé',
  address: 'Praça da Sé - lado ímpar',
  status: 200,
  ok: true,
  statusText: 'ok',
};
const OPENCEP = {
  cep: '01001-000',
  logradouro: 'Praça da Sé',
  complemento: 'lado ímpar',
  unidade: '',
  bairro: 'Sé',
  localidade: 'São Paulo',
  uf: 'SP',
  ibge: '3550308',
};

// O que cada API falsa pode fazer.
const respondeCom = (dados: object) => () => Response.json(dados);
const falhaCom = (status: number) => () => new Response(null, { status });
const demoraDemais = () => () => {
  throw new DOMException('demorou demais', 'TimeoutError');
};

type ApiFalsa = () => Response;
interface ApisFalsas {
  viacep: ApiFalsa;
  brasilapi: ApiFalsa;
  awesomeapi: ApiFalsa;
  apicep: ApiFalsa;
  opencep: ApiFalsa;
}

// Por padrão, todas as APIs respondem com sucesso.
const TODAS_RESPONDEM: ApisFalsas = {
  viacep: respondeCom(VIACEP),
  brasilapi: respondeCom(BRASILAPI),
  awesomeapi: respondeCom(AWESOMEAPI),
  apicep: respondeCom(APICEP),
  opencep: respondeCom(OPENCEP),
};

// Faz todas as APIs se comportarem do mesmo jeito.
const todasAsApis = (comportamento: () => ApiFalsa): ApisFalsas => ({
  viacep: comportamento(),
  brasilapi: comportamento(),
  awesomeapi: comportamento(),
  apicep: comportamento(),
  opencep: comportamento(),
});

// Troca o fetch de verdade por um falso, que responde de acordo com a URL.
// Só é preciso informar as APIs que devem se comportar diferente do padrão.
function simularApis(apis: Partial<ApisFalsas> = {}) {
  const { viacep, brasilapi, awesomeapi, apicep, opencep } = {
    ...TODAS_RESPONDEM,
    ...apis,
  };
  const fetchFalso = vi.fn(async (url: string) => {
    if (url.includes('viacep')) return viacep();
    if (url.includes('brasilapi')) return brasilapi();
    if (url.includes('awesomeapi')) return awesomeapi();
    if (url.includes('apicep')) return apicep();
    if (url.includes('opencep')) return opencep();
    throw new Error(`URL inesperada: ${url}`);
  });
  vi.stubGlobal('fetch', fetchFalso);
  return fetchFalso;
}

// Cria um service já posicionado para começar a consulta por uma API específica.
async function serviceComecandoPor(nome: string) {
  const service = new CepService();
  const ordem = ['viacep', 'brasilapi', 'awesomeapi', 'apicep', 'opencep'];
  for (let i = 0; i < ordem.indexOf(nome); i++) {
    await service.buscar('01001000');
  }
  return service;
}

beforeAll(() => Logger.overrideLogger(false)); // esconde os logs durante os testes
afterEach(() => vi.unstubAllGlobals());

describe('CepService', () => {
  it('devolve o endereço no formato único e diz qual API respondeu', async () => {
    simularApis();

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
    simularApis();
    const service = new CepService();

    const apis: string[] = [];
    for (let i = 0; i < 6; i++) {
      apis.push((await service.buscar('01001000')).api);
    }

    expect(apis).toEqual([
      'viacep',
      'brasilapi',
      'awesomeapi',
      'apicep',
      'opencep',
      'viacep',
    ]);
  });

  it('converte a resposta da ApiCEP e chama a URL com hífen', async () => {
    const fetchFalso = simularApis();
    const service = await serviceComecandoPor('apicep');
    fetchFalso.mockClear();

    const resultado = await service.buscar('01001000');

    expect(fetchFalso).toHaveBeenCalledWith(
      'https://cdn.apicep.com/file/apicep/01001-000.json',
      expect.anything(),
    );
    expect(resultado).toEqual({
      cep: '01001000',
      logradouro: 'Praça da Sé - lado ímpar',
      complemento: '',
      bairro: 'Sé',
      cidade: 'São Paulo',
      estado: 'SP',
      api: 'apicep',
      latenciaMs: expect.any(Number),
    });
  });

  it('converte a resposta do OpenCEP', async () => {
    const fetchFalso = simularApis();
    const service = await serviceComecandoPor('opencep');
    fetchFalso.mockClear();

    const resultado = await service.buscar('01001000');

    expect(fetchFalso).toHaveBeenCalledWith(
      'https://opencep.com/v1/01001000',
      expect.anything(),
    );
    expect(resultado).toEqual({
      cep: '01001000',
      logradouro: 'Praça da Sé',
      complemento: 'lado ímpar',
      bairro: 'Sé',
      cidade: 'São Paulo',
      estado: 'SP',
      api: 'opencep',
      latenciaMs: expect.any(Number),
    });
  });

  it('tenta a próxima API quando a primeira está fora do ar', async () => {
    simularApis({ viacep: falhaCom(500) });

    const resultado = await new CepService().buscar('01001000');

    expect(resultado.api).toBe('brasilapi');
  });

  it('tenta a próxima API quando a primeira demora demais', async () => {
    simularApis({ viacep: demoraDemais() });

    const resultado = await new CepService().buscar('01001000');

    expect(resultado.api).toBe('brasilapi');
  });

  it('chega até a última API se todas as outras falharem', async () => {
    simularApis({
      viacep: falhaCom(500),
      brasilapi: demoraDemais(),
      awesomeapi: falhaCom(503),
      apicep: falhaCom(429),
    });

    const resultado = await new CepService().buscar('01001000');

    expect(resultado.api).toBe('opencep');
  });

  it('devolve 404 quando todas as APIs dizem que o CEP não existe', async () => {
    simularApis({
      viacep: respondeCom({ erro: true }),
      brasilapi: falhaCom(404),
      awesomeapi: falhaCom(404),
      apicep: respondeCom({ status: 404, ok: false }),
      opencep: respondeCom({ error: 'CEP não encontrado' }),
    });

    await expect(new CepService().buscar('99999999')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('devolve 503 quando todas as APIs estão fora do ar', async () => {
    simularApis(todasAsApis(() => falhaCom(500)));

    await expect(new CepService().buscar('01001000')).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('devolve 504 quando todas as APIs demoram demais', async () => {
    simularApis(todasAsApis(demoraDemais));

    await expect(new CepService().buscar('01001000')).rejects.toThrow(
      GatewayTimeoutException,
    );
  });

  it('devolve 400 para CEP inválido, sem chamar nenhuma API', async () => {
    const fetchFalso = simularApis();

    await expect(new CepService().buscar('123')).rejects.toThrow(
      BadRequestException,
    );
    expect(fetchFalso).not.toHaveBeenCalled();
  });
});

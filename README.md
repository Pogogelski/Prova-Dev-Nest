# API de CEP

API em NestJS que consulta CEP em cinco APIs externas (ViaCEP, BrasilAPI,
AwesomeAPI, ApiCEP e OpenCEP) e continua funcionando quando alguma delas falha.

```bash
npm install
npm run start:dev   # http://localhost:3000/cep/01001000
npm test
```

## Arquivos

```
src/
├── main.ts               sobe o servidor
├── cep.controller.ts     recebe o GET /cep/:cep
├── cep.service.ts        valida o CEP, alterna as APIs e trata os erros
├── apis.ts               a lista das APIs externas
└── cep.service.spec.ts   testes
```

## Resposta

`GET /cep/01001-000` (com ou sem o traço):

```json
{
  "cep": "01001000",
  "logradouro": "Praça da Sé",
  "complemento": "lado ímpar",
  "bairro": "Sé",
  "cidade": "São Paulo",
  "estado": "SP",
  "api": "viacep",
  "latenciaMs": 120
}
```

O formato é sempre o mesmo, não importa qual API respondeu. O campo `api` diz
de onde veio o endereço, e `latenciaMs` quanto essa API demorou para responder.

## Como funciona

1. **Alterna as APIs (round-robin):** a 1ª consulta começa pelo ViaCEP, a 2ª
   pela BrasilAPI, a 3ª pela AwesomeAPI, a 4ª pela ApiCEP, a 5ª pelo OpenCEP,
   e na 6ª volta ao ViaCEP.
2. **Se uma falhar, tenta a próxima** na mesma requisição.
3. **Cada API tem no máximo 3 segundos** para responder. Se demorar mais,
   desistimos dela e tentamos a próxima.

## As perguntas do teste

**Abstração: se adicionarmos uma nova API, o que muda?**
Só o arquivo `apis.ts`: entra mais um item na lista, com o nome, a URL e como
converter a resposta para o nosso formato. O service e o controller não mudam.

**Resiliência: e se uma API demorar 30 segundos? E se todas caírem?**
Ninguém espera 30 segundos: depois de 3 segundos a API é abandonada e a próxima é
chamada. Se todas falharem, a API responde `503` com o motivo de cada falha.

**Observabilidade: como descobrir o que aconteceu em produção?**
Cada tentativa gera uma linha de log com a API, o CEP, o tempo e o motivo da
falha:

```
WARN [CepService] viacep falhou para o CEP 01001000 em 3001ms: viacep demorou mais de 3000ms
LOG  [CepService] brasilapi respondeu o CEP 01001000 em 120ms
```

**Tratamento de erros: timeout não é a mesma coisa que 404.**
Cada problema vira um erro diferente:

| Situação                                  | Status |
| ----------------------------------------- | ------ |
| CEP com formato inválido (ex.: `123`)     | `400`  |
| Todas as APIs dizem que o CEP não existe  | `404`  |
| As APIs estão fora do ar ou com erro      | `503`  |
| Todas as APIs demoraram demais            | `504`  |

Só respondemos `404` quando **todas** as APIs confirmam que o CEP não existe. Se
uma delas estava fora do ar, pode ser que ela conhecesse o CEP, então o erro é
`503`.

## Testes

`npm test` roda 11 testes. Nenhum acessa a internet: o `fetch` é trocado por um
falso que devolve a resposta que cada teste precisa.

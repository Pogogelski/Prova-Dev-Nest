# Guia de estudo — linha a linha

Explicação do código: o que cada linha faz, **onde** acontece e **por quê**.
Ênfase em round-robin, variáveis e fluxo de execução.

> Este arquivo é material de estudo pessoal. **Não commitar** — ele não faz parte
> da entrega.

---

## Índice

1. [O caminho de uma requisição](#1-o-caminho-de-uma-requisição)
2. [main.ts — sobe o servidor](#2-maints--sobe-o-servidor)
3. [cep.controller.ts — recebe e repassa](#3-cepcontrollerts--recebe-e-repassa)
4. [apis.ts — a abstração](#4-apists--a-abstração)
5. [cep.service.ts — o cérebro](#5-cepservicets--o-cérebro)
6. [Como o erro vira resposta HTTP](#6-como-o-erro-vira-resposta-http)
7. [Os testes](#7-os-testes)
8. [Onde mora cada responsabilidade](#8-onde-mora-cada-responsabilidade)
9. [Perguntas prováveis e respostas curtas](#9-perguntas-prováveis-e-respostas-curtas)
10. [Vocabulário das variáveis](#10-vocabulário-das-variáveis)
11. [Checklist de resiliência](#checklist-de-resiliência-decorar)

---

## 1. O caminho de uma requisição

São só 4 arquivos de código (mais 1 de testes). Um `GET /cep/01001-000` passa por
eles nesta ordem:

```
main.ts                   → o servidor já está de pé e o Nest encontra a rota
   ↓
CepController.buscar      → pega o "01001-000" da URL e chama o service
   ↓
CepService.buscar         → limpa e valida o CEP, decide a ordem das APIs (round-robin)
   ↓   para cada API da lista, até uma dar certo:
CepService.consultarApi   → faz o fetch com limite de 3s; cada problema vira um erro diferente
   ↓
api.converter (apis.ts)   → traduz a resposta daquela API para o formato único
   ↓
volta { ...endereco, api } → o Nest transforma em JSON → HTTP 200
```

Se algo der errado, o service lança uma **exceção pronta do Nest**
(`NotFoundException`, `ServiceUnavailableException`...) e o próprio Nest transforma
ela em resposta HTTP com o status certo. Não existe filtro de erro customizado
(seção 6).

---

## 2. `main.ts` — sobe o servidor

```ts
@Module({
  controllers: [CepController],
  providers: [CepService],
})
class AppModule {}
```
**Linha 7-11.** O módulo é a **lista de peças** da aplicação.

- `controllers` = quem recebe requisição HTTP.
- `providers` = classes que o Nest cria sozinho e entrega para quem pedir
  (injeção de dependência).

O Nest cria **uma única instância** do `CepService` e entrega essa mesma instância
para o controller. Guarde isso: é o que faz o round-robin funcionar (seção 5.1).

**Por que o módulo está dentro do `main.ts`?** Normalmente ele fica num arquivo
`app.module.ts`. Como a aplicação tem um módulo só e ninguém mais importa ele,
deixar aqui é um arquivo a menos.

```ts
const app = await NestFactory.create(AppModule);
```
**Linha 14.** O Nest lê o módulo, cria o `CepService`, cria o `CepController`
passando o service para ele, e monta um servidor Express por baixo.

```ts
await app.listen(process.env.PORT ?? 3000);
```
**Linha 15.** `??` = "se a variável `PORT` não existir, usa 3000".

```ts
await bootstrap();
```
**Linha 18.** `await` fora de uma função (top-level await). Só funciona porque o
`package.json` tem `"type": "module"`, ou seja, o projeto usa ESM. É também por isso
que **todo import termina em `.js`**, mesmo os arquivos sendo `.ts`: no ESM a
extensão é obrigatória, e o TypeScript transforma `.ts` em `.js` sem mexer no
caminho do import.

---

## 3. `cep.controller.ts` — recebe e repassa

```ts
@Controller('cep')
export class CepController {
  constructor(private readonly cepService: CepService) {}
```
**Linha 4-6.** `@Controller('cep')` = toda rota desta classe começa com `/cep`.

O construtor pede um `CepService` e o Nest entrega aquela instância única que ele
criou. `private readonly cepService` é um atalho do TypeScript (*parameter
property*): declara o campo e já guarda o valor recebido, tudo na mesma linha.

```ts
@Get(':cep')
buscar(@Param('cep') cep: string) {
  return this.cepService.buscar(cep);
}
```
**Linha 10-13.** `@Get(':cep')` = `GET /cep/<qualquer coisa>`. O `:cep` é um
parâmetro da URL, e `@Param('cep')` pega esse pedaço. Em `GET /cep/01001-000`, a
variável `cep` vale `"01001-000"`.

Três pontos que podem ser perguntados:

1. **Não tem `try/catch`.** Se o service lança `NotFoundException`, o Nest pega e
   responde 404 sozinho.
2. **Não tem `async/await`.** O método só repassa a Promise do service; o Nest
   espera ela terminar e transforma o resultado em JSON.
3. **O controller não valida nada.** Validar é regra, e regra fica no service. O
   controller só recebe e repassa.

---

## 4. `apis.ts` — a abstração

Este é o arquivo que responde **"se amanhã adicionarmos outra API, o que muda?"**.

### 4.1 O formato único

```ts
export interface Endereco {
  cep: string;
  logradouro: string;
  complemento: string;
  bairro: string;
  cidade: string;
  estado: string;
}
```
**Linha 2-9.** É o que o cliente da nossa API **sempre** recebe, não importa quem
respondeu. Cada API externa chama os campos de um jeito:

| Nosso campo   | ViaCEP              | BrasilAPI      | AwesomeAPI |
| ------------- | ------------------- | -------------- | ---------- |
| `cep`         | `cep` (com traço)   | `cep`          | `cep`      |
| `logradouro`  | `logradouro`        | `street`       | `address`  |
| `complemento` | `complemento`       | não tem        | não tem    |
| `bairro`      | `bairro`            | `neighborhood` | `district` |
| `cidade`      | `localidade`        | `city`         | `city`     |
| `estado`      | `uf`                | `state`        | `state`    |

Traduzir essas diferenças é trabalho de cada item da lista `APIS_DE_CEP`.

### 4.2 O molde de uma API

```ts
export interface ApiDeCep {
  nome: string;
  url: (cep: string) => string;
  converter: (dados: any) => Endereco | null;
}
```
**Linha 13-18.** **A abstração inteira, em três campos.** O service só conhece este
molde; ele não sabe que o ViaCEP existe.

- `nome` — aparece no log e no campo `api` da resposta.
- `url` — uma **função** que recebe o CEP e devolve a URL. É função porque o CEP
  fica no meio da URL (`/ws/01001000/json/`), e uma template string resolve todos
  os casos.
- `converter` — recebe a resposta crua da API e devolve um `Endereco`, ou `null`
  quando a API diz que o CEP não existe. `dados: any` porque cada API manda um
  formato diferente, e o converter é justamente quem sabe ler esse formato.

### 4.3 A lista

```ts
export const APIS_DE_CEP: ApiDeCep[] = [
```
**Linha 22.** A lista das APIs. A ordem da lista é a ordem base; o round-robin
depois gira ela (seção 5.6).

#### ViaCEP (linha 23-38)

```ts
converter: (dados) => {
  // O ViaCEP não usa 404: responde 200 com { "erro": true }.
  if (dados.erro) return null;
```
**Linha 26-28.** A esquisitice do ViaCEP: **CEP que não existe vem com status 200**
e um campo `erro`. Esse campo às vezes vem `true` e às vezes vem a string `"true"`.
O `if (dados.erro)` funciona para os dois, porque os dois são "verdadeiros" no
JavaScript (*truthy*).

Essa esquisitice **fica presa aqui**. O service nunca fica sabendo; ele só sabe que
`null` significa "não encontrado".

```ts
cep: dados.cep.replace('-', ''),
```
**Linha 30.** O ViaCEP manda `"01001-000"`, com traço. O nosso formato é só números.
As três APIs usam esse mesmo `replace`, por segurança: se uma delas passar a mandar
com traço, nada quebra.

```ts
cidade: dados.localidade,
estado: dados.uf,
```
**Linha 34-35.** A tradução de nome: `localidade → cidade`, `uf → estado`.

**Detalhe importante:** o objeto é montado **campo por campo**. Tudo que a API manda
a mais (o ViaCEP manda `ibge`, `ddd`, `siafi`; a AwesomeAPI manda `lat`, `lng`) é
descartado. O cliente recebe só os 6 campos do contrato.

#### BrasilAPI (linha 39-50)

```ts
converter: (dados) => ({
```
**Linha 42.** Repare nos **parênteses em volta das chaves**: `=> ({ ... })`. Numa
arrow function, `=> { }` seria o corpo da função; `=> ({ })` devolve um objeto
direto. Aqui não precisa de `if`, porque a BrasilAPI avisa "não encontrado" com um
404 de verdade, e quem trata o 404 é o service.

```ts
complemento: '', // a BrasilAPI não devolve complemento
```
**Linha 45.** A BrasilAPI não tem esse campo. Devolver `''` em vez de não mandar o
campo mantém o contrato: o cliente sempre recebe os mesmos 6 campos.

#### AwesomeAPI (linha 51-62)

```ts
logradouro: dados.address,
```
**Linha 56.** A AwesomeAPI já manda o endereço montado (`"Praça da Sé"`). Também
avisa "não encontrado" com 404, igual à BrasilAPI.

### 4.4 Como adicionar uma quarta API

Só colar mais um bloco na lista:

```ts
{
  nome: 'novaapi',
  url: (cep) => `https://nova-api.com/cep/${cep}`,
  converter: (dados) => ({
    cep: dados.cep.replace('-', ''),
    logradouro: dados.rua,
    // ...
  }),
},
```

O service, o controller e o formato da resposta não mudam. O round-robin já
inclui a API nova sozinho, porque usa `APIS_DE_CEP.length`.

---

## 5. `cep.service.ts` — o cérebro

Aqui ficam a validação, o round-robin, o failover, o timeout e a decisão de qual
erro devolver.

### 5.1 O estado

```ts
const TEMPO_LIMITE_MS = 3000;
```
**Linha 13.** Quanto tempo cada API tem para responder: 3 segundos. Fica fora da
classe porque é uma constante, não muda nunca.

```ts
@Injectable()
export class CepService {
  private readonly logger = new Logger('CepService');
```
**Linha 15-17.** `@Injectable()` marca a classe como algo que o Nest pode criar e
injetar. O `'CepService'` do logger aparece como prefixo em toda linha de log:
`[CepService] viacep respondeu o CEP 01001000 em 120ms`.

```ts
private proximaPosicao = 0;
```
**Linha 20.** **A única variável do sistema que muda com o tempo**, e ela é o
round-robin inteiro. Guarda a posição da API que vai começar a **próxima** consulta.

O ponto que pode ser testado na entrevista: **o `CepService` é singleton.** O Nest
cria uma instância só, no boot, para a aplicação inteira. Por isso
`proximaPosicao` **sobrevive entre requisições**: a requisição 1 muda o valor para
1, e a requisição 2 lê esse 1.

Se o service fosse `@Injectable({ scope: Scope.REQUEST })`, nasceria uma instância
nova a cada requisição, `proximaPosicao` seria sempre 0 e **o round-robin não
existiria**: seria sempre o ViaCEP primeiro.

### 5.2 A validação

```ts
async buscar(cepRecebido: string): Promise<Endereco & { api: string }> {
```
**Linha 22.** O retorno é `Endereco & { api: string }`: o `&` quer dizer "tudo do
`Endereco` **e mais** o campo `api`".

```ts
const cep = cepRecebido.replace(/\D/g, '');
```
**Linha 24.** Duas variáveis com papéis diferentes: `cepRecebido` é o que o
cliente digitou, `cep` é só os números. Na regex, `\D` = "qualquer coisa que não
seja dígito" e `g` = "todas as ocorrências". Então `" 01001-000 "` vira
`"01001000"`.

```ts
if (cep.length !== 8) {
  throw new BadRequestException('CEP inválido. Envie 8 números.');
}
```
**Linha 25-27.** Não tem 8 números? **400 na hora**, sem chamar nenhuma API. CEP
errado é erro de quem chamou, não tem por que gastar uma chamada externa. O teste
da linha 144 do spec prova isso: o `fetch` não é chamado nenhuma vez.

### 5.3 O loop de failover

```ts
const erros: Error[] = [];
```
**Linha 29.** O **acumulador de falhas**. Cada API que falhar deixa o seu erro aqui.
No fim, é olhando essa lista que o service decide entre 404, 503 e 504.

```ts
for (const api of this.ordemDasApis()) {
```
**Linha 31.** `this.ordemDasApis()` é chamado **uma vez só**, no começo do `for`. A
lista girada é criada, e o `for` percorre ela. Ou seja: **o round-robin avança uma
vez por requisição, não uma vez por tentativa.**

```ts
const inicio = Date.now();
```
**Linha 32.** A hora (em milissegundos) em que **esta tentativa** começou. Fica
dentro do loop, então cada API tem o seu tempo medido separado: dá para dizer
"viacep demorou 3001ms, brasilapi demorou 120ms".

```ts
const endereco = await this.consultarApi(api, cep);
this.logger.log(`${api.nome} respondeu o CEP ${cep} em ${Date.now() - inicio}ms`);
return { ...endereco, api: api.nome };
```
**Linha 34-38.** O caminho feliz. O `return` **sai do loop e da função**: as APIs
que sobraram nunca são chamadas. Não é "consulta as três e compara", é **"a
primeira que responder ganha"**.

`{ ...endereco, api: api.nome }` copia todos os campos do endereço (`...` é o
*spread*) e acrescenta o campo `api`.

```ts
} catch (erro: any) {
  this.logger.warn(`${api.nome} falhou para o CEP ${cep} em ${Date.now() - inicio}ms: ${erro.message}`);
  erros.push(erro);
}
```
**Linha 39-45.** O caminho de falha: loga o motivo e guarda o erro na lista.

O mais importante: **não tem `throw` nem `break` aqui.** O `catch` "segura" o erro e
o `for` continua para a próxima API. **Isso é o failover.**

- É `warn` e não `error` porque ainda pode dar certo na próxima API.
- `erro: any` porque o TypeScript trata o erro do `catch` como `unknown` (em JS
  dá para lançar qualquer coisa, até `throw 42`). Com `any` dá para ler
  `erro.message`.
- Este `catch` pega **qualquer** erro, não só os que a gente lança. Se uma API
  devolver HTML no lugar de JSON (`resposta.json()` explode) ou um JSON sem o
  campo `cep` (o `converter` explode), cai aqui também, e o código tenta a próxima
  API. É uma rede de segurança.

### 5.4 A decisão final

Se o código chegou na linha 48, o loop terminou sem nenhum `return`: **nenhuma API
conseguiu responder.** Agora é preciso escolher o erro certo.

```ts
const motivos = erros.map((erro) => erro.message).join(' | ');
```
**Linha 49.** Junta as mensagens numa frase só, por exemplo:
`"viacep respondeu com erro 500 | brasilapi está fora do ar | awesomeapi demorou mais de 3000ms"`.
Ela vai na mensagem do 503/504, então quem chamou também vê o que aconteceu.

```ts
if (erros.every((erro) => erro instanceof NotFoundException)) {
  throw new NotFoundException(`CEP ${cep} não encontrado.`);
}
```
**Linha 52-54.** `every` = "todos os itens passam no teste?". `instanceof` = "este
erro é dessa classe?". Então: **só é 404 se TODAS as APIs disseram que o CEP não
existe.**

**Por que exigir unanimidade?** Porque as bases das APIs não são iguais. Um CEP
novo pode já estar na BrasilAPI e ainda não estar no ViaCEP. E se uma API estava
fora do ar, pode ser que ela conhecesse o CEP. Responder 404 seria dizer "esse CEP
não existe" sem ter certeza.

```ts
if (erros.every((erro) => erro instanceof GatewayTimeoutException)) {
  throw new GatewayTimeoutException(`Todas as APIs demoraram demais: ${motivos}`);
}
throw new ServiceUnavailableException(`Nenhuma API de CEP respondeu: ${motivos}`);
```
**Linha 55-62.** Se todas só **demoraram**, é 504. Qualquer outra mistura é 503.

Exemplos para decorar:

| viacep        | brasilapi     | awesomeapi    | Resposta |
| ------------- | ------------- | ------------- | -------- |
| não encontrou | não encontrou | não encontrou | **404**  |
| demorou       | demorou       | demorou       | **504**  |
| erro 500      | fora do ar    | erro 500      | **503**  |
| não encontrou | erro 500      | não encontrou | **503**  |
| demorou       | não encontrou | demorou       | **503**  |

**Por que separar 503 de 504?** O significado é diferente: 504 diz "as APIs estão
lentas, tentar de novo pode resolver"; 503 diz "as APIs estão com problema".

### 5.5 `consultarApi` — cada problema vira um erro diferente

```ts
let resposta: Response;
```
**Linha 67.** Declarada **fora** do `try` porque é usada depois dele. É `let` porque
recebe o valor dentro do `try`.

```ts
resposta = await fetch(api.url(cep), {
  signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
});
```
**Linha 69-71.** A linha mais importante para a pergunta dos 30 segundos.

`AbortSignal.timeout(3000)` é um **cronômetro**: depois de 3s ele cancela o `fetch`.
E ele é criado **dentro do `consultarApi`**, ou seja, um cronômetro **novo para cada
API**. Se fosse um cronômetro só para a requisição inteira, o ViaCEP gastaria os 3s
e as outras APIs receberiam um cronômetro já estourado: o failover não serviria
para nada.

Conta do pior caso: **3 APIs × 3s = 9s**, e nunca mais que isso. Sem o cronômetro,
uma API travada deixaria a requisição esperando 30 segundos ou mais.

```ts
} catch (erro: any) {
  if (erro.name === 'TimeoutError') {
    throw new GatewayTimeoutException(`${api.nome} demorou mais de ${TEMPO_LIMITE_MS}ms`);
  }
  throw new ServiceUnavailableException(`${api.nome} está fora do ar`);
}
```
**Linha 72-79.** O `fetch` só dá erro quando **não chegou resposta nenhuma**:

- o cronômetro estourou → o erro se chama `TimeoutError` → vira erro de **demora**;
- qualquer outro motivo (DNS não achou o site, conexão recusada, sem internet) →
  vira **fora do ar**.

```ts
if (resposta.status === 404) {
  throw new NotFoundException(`${api.nome} não encontrou o CEP`);
}
if (!resposta.ok) {
  throw new ServiceUnavailableException(`${api.nome} respondeu com erro ${resposta.status}`);
}
```
**Linha 81-88.** Chegou resposta, agora é olhar o status.

- **A ordem importa:** o 404 é testado **antes** do `!resposta.ok`. Se fosse ao
  contrário, um 404 seria tratado como "API com erro".
- `resposta.ok` é `true` para status de 200 a 299. Um 500, 503 ou 429 cai no
  segundo `if`.
- Um 404 de uma API **não é "API fora do ar"**: ela respondeu, rápido e certo. Por
  isso ele tem um erro próprio.

```ts
const endereco = api.converter(await resposta.json());
if (!endereco) {
  throw new NotFoundException(`${api.nome} não encontrou o CEP`);
}
return endereco;
```
**Linha 90-94.** Lê o corpo como JSON e entrega para o `converter` **daquela** API.
O service não sabe qual API é, ele só chama `converter`. **Isso é a abstração
funcionando.** Se o converter devolveu `null` (o caso do ViaCEP), é "não
encontrado".

Resumo do que cada situação vira:

| O que aconteceu              | Erro lançado                  | No fim vira       |
| ---------------------------- | ----------------------------- | ----------------- |
| Passou de 3s                 | `GatewayTimeoutException`     | 504, se todas     |
| Erro de rede                 | `ServiceUnavailableException` | 503               |
| Status 404                   | `NotFoundException`           | 404, se todas     |
| Status de erro (500, 503...) | `ServiceUnavailableException` | 503               |
| `converter` devolveu `null`  | `NotFoundException`           | 404, se todas     |

**Detalhe fino:** esses erros **não vão direto para o cliente**. Eles são pegos pelo
`catch` do loop (linha 39) e guardados em `erros`. Aqui eles funcionam como
**etiquetas** do que aconteceu. Só o erro da decisão final (linhas 52-62) chega
ao cliente.

### 5.6 O round-robin, linha a linha

```ts
private ordemDasApis(): ApiDeCep[] {
  const inicio = this.proximaPosicao;
  this.proximaPosicao = (this.proximaPosicao + 1) % APIS_DE_CEP.length;
  return [...APIS_DE_CEP.slice(inicio), ...APIS_DE_CEP.slice(0, inicio)];
}
```

Três linhas. A lista é `[viacep, brasilapi, awesomeapi]`, com `length = 3`.

**Linha 102 — `const inicio = this.proximaPosicao;`**
Guarda uma **cópia** da posição **antes** de mudar. Essa cópia é onde a lista
**desta** requisição começa.

**Linha 103 — `this.proximaPosicao = (this.proximaPosicao + 1) % APIS_DE_CEP.length;`**
Avança a posição para a **próxima** requisição. O `%` é o **resto da divisão**, e é
ele que faz dar a volta: quando chega em 3, `3 % 3 = 0` e volta para o começo. Sem
o `%` seria preciso um `if (posicao >= 3) posicao = 0`.

**Linha 104 — `return [...slice(inicio), ...slice(0, inicio)];`**
Monta a lista girada **sem mudar a lista original**.
- `slice(inicio)` = do `inicio` até o fim.
- `slice(0, inicio)` = do começo até o `inicio` (sem incluir ele).
- Os dois `...` juntam os dois pedaços num array novo.

Simulando:

| Consulta | `inicio` lido | `proximaPosicao` fica | `slice(inicio)`                 | `slice(0, inicio)`   | Ordem das tentativas                     |
| -------- | ------------- | --------------------- | ------------------------------- | -------------------- | ---------------------------------------- |
| 1ª       | 0             | 1                     | `[viacep, brasilapi, awesomeapi]` | `[]`               | **viacep** → brasilapi → awesomeapi      |
| 2ª       | 1             | 2                     | `[brasilapi, awesomeapi]`       | `[viacep]`           | **brasilapi** → awesomeapi → viacep      |
| 3ª       | 2             | 0                     | `[awesomeapi]`                  | `[viacep, brasilapi]` | **awesomeapi** → viacep → brasilapi     |
| 4ª       | 0             | 1                     | `[viacep, brasilapi, awesomeapi]` | `[]`               | **viacep** → ... (o ciclo recomeça)      |

**Por que fazer isso?**

1. **Divide a carga.** Sem round-robin, o ViaCEP levaria 100% das chamadas. Com ele,
   cada API leva mais ou menos 1/3.
2. **Uma API lenta atrapalha menos.** Se o ViaCEP ficar lento, sem round-robin
   **toda** requisição esperaria os 3s dele antes de ir para a próxima. Com
   round-robin, só 1/3 das requisições começa por ele.

**E se duas requisições chegarem ao mesmo tempo?** Não tem problema. O JavaScript
roda uma coisa de cada vez (single-thread), e essas três linhas não têm `await` no
meio. Então uma requisição termina as três linhas antes da outra começar, e as duas
nunca pegam a mesma posição.

**Round-robin e failover são coisas diferentes, que trabalham juntas.** O
round-robin escolhe **por onde a lista começa**. O failover é **seguir para a
próxima quando uma falha**. A lista girada sempre tem as três APIs, nenhuma é pulada.

---

## 6. Como o erro vira resposta HTTP

O Nest já vem com um tratador de exceções. Qualquer exceção HTTP do Nest lançada em
qualquer lugar vira um JSON com o status certo:

```json
{ "message": "CEP 00000001 não encontrado.", "error": "Not Found", "statusCode": 404 }
```

As quatro que o projeto usa:

| Classe                        | Status | Quando                                   |
| ----------------------------- | ------ | ---------------------------------------- |
| `BadRequestException`         | 400    | CEP com formato inválido                 |
| `NotFoundException`           | 404    | Todas as APIs dizem que o CEP não existe |
| `ServiceUnavailableException` | 503    | APIs fora do ar ou com erro              |
| `GatewayTimeoutException`     | 504    | Todas as APIs demoraram demais           |

Por isso **não tem `try/catch` no controller nem filtro customizado**: o service
lança a exceção certa e o Nest faz o resto.

Se escapasse um erro que **não** é dessas classes (um bug, por exemplo), o Nest
responderia `500 Internal server error`. No nosso código isso não acontece, porque
o `buscar` sempre termina numa das quatro exceções da tabela.

---

## 7. Os testes

Um arquivo, 8 testes: `npm test`. **Nenhum teste acessa a internet e nenhum espera
tempo real.**

### 7.1 As peças do teste

```ts
const VIACEP = { cep: '01001-000', logradouro: 'Praça da Sé', ... };
const BRASILAPI = { cep: '01001000', street: 'Praça da Sé', ... };
const AWESOMEAPI = { cep: '01001000', address: 'Praça da Sé', ... };
```
**Linha 12-33.** Respostas de exemplo **no formato real de cada API** (repare que os
nomes dos campos são diferentes). Assim os testes também exercitam os
`converter` de verdade do `apis.ts`.

```ts
const respondeCom = (dados: object) => () => Response.json(dados);
```
**Linha 36.** `Response.json(dados)` cria uma resposta HTTP de verdade, com status
200 e o JSON no corpo.

Repare que `respondeCom` devolve uma **função** que cria a resposta, e não a
resposta pronta. Por quê? Porque **o corpo de uma `Response` só pode ser lido uma
vez**. No teste do round-robin o ViaCEP é chamado duas vezes (na 1ª e na 4ª
consulta), então cada chamada precisa de uma resposta nova.

```ts
const falhaCom = (status: number) => () => new Response(null, { status });
```
**Linha 37.** Uma resposta sem corpo, só com o status (500, 404...).

```ts
const demoraDemais = () => () => {
  throw new DOMException('demorou demais', 'TimeoutError');
};
```
**Linha 38-40.** Lança **o mesmo erro** que o `fetch` lança quando o cronômetro
estoura (um erro com o nome `TimeoutError`). Mas lança **na hora**, sem esperar 3s
de verdade.

```ts
function simularApis(viacep, brasilapi, awesomeapi) {
  const fetchFalso = vi.fn(async (url: string) => {
    if (url.includes('viacep')) return viacep();
    if (url.includes('brasilapi')) return brasilapi();
    return awesomeapi();
  });
  vi.stubGlobal('fetch', fetchFalso);
  return fetchFalso;
}
```
**Linha 43-55.** Troca o `fetch` de verdade por um falso.

- `vi.fn(...)` cria uma função falsa que **anota cada chamada** (dá para perguntar
  depois "você foi chamada?").
- Ela olha a URL para saber qual API está sendo chamada e devolve a resposta
  combinada para aquela API.
- `vi.stubGlobal('fetch', fetchFalso)` faz o `fetch` do código usar a função falsa.
- Devolve `fetchFalso` para o teste conseguir checar as chamadas.

```ts
beforeAll(() => Logger.overrideLogger(false));
afterEach(() => vi.unstubAllGlobals());
```
**Linha 57-58.** `beforeAll`: desliga os logs durante os testes, senão a saída
ficaria cheia de `WARN` (que aqui são esperados). `afterEach`: depois de cada
teste, devolve o `fetch` de verdade. Sem isso, o `fetch` falso de um teste
**vazaria** para o próximo.

**Cada teste faz `new CepService()`.** Um service novo começa com
`proximaPosicao = 0`, então a primeira API é sempre o ViaCEP e o resultado é
previsível. Dá para criar o service com `new` direto, sem o Nest, porque ele não
recebe nada no construtor.

### 7.2 Teste por teste

| Linha | Teste                          | O que prova                                                                                       |
| ----- | ------------------------------ | ------------------------------------------------------------------------------------------------- |
| 61    | formato único                  | Com `toEqual`: a resposta tem **exatamente** os 6 campos + `api: 'viacep'`, e o traço sumiu do CEP |
| 81    | round-robin                    | 4 consultas: viacep, brasilapi, awesomeapi, viacep                                                |
| 100   | primeira fora do ar            | ViaCEP dá 500 → a BrasilAPI responde                                                              |
| 108   | primeira demora                | ViaCEP estoura o tempo → a BrasilAPI responde                                                     |
| 120   | 404                            | As três dizem "não existe", cada uma do seu jeito (ViaCEP com `erro: true`, as outras com 404)    |
| 128   | 503                            | As três fora do ar                                                                                |
| 136   | 504                            | As três demoram demais                                                                            |
| 144   | 400                            | CEP `123` é recusado e `fetchFalso` **não foi chamado**                                           |

Três detalhes que valem explicar:

- **Por que 4 consultas no round-robin, e não 3?** A 4ª voltando para o ViaCEP é o
  que **prova que o ciclo fecha**. E o teste usa o **mesmo** `service` nas 4,
  provando que `proximaPosicao` continua valendo entre uma chamada e outra.
- **`toEqual` x `toMatchObject`:** o `toMatchObject` aceita campos a mais; o
  `toEqual` exige o objeto exatamente igual. É o `toEqual` que garante o contrato.
- **`rejects.toThrow(NotFoundException)`:** a Promise tem que falhar, e com um erro
  dessa classe.

---

## 8. Onde mora cada responsabilidade

| Onde                  | O quê                                                    | Por que ali                                                   |
| --------------------- | -------------------------------------------------------- | ------------------------------------------------------------- |
| `main.ts`             | sobe o servidor e lista as peças (módulo)                | Ponto de entrada da aplicação                                 |
| `cep.controller.ts`   | recebe `GET /cep/:cep` e repassa                         | Controller não tem regra nem `try/catch`                      |
| `apis.ts`             | quem são as APIs e como ler a resposta de cada uma       | Toda esquisitice de API fica presa aqui                       |
| `cep.service.ts`      | validar, round-robin, timeout, failover, escolher o erro | Toda a regra; não conhece nenhuma API pelo nome               |
| Nest (já vem pronto)  | exceção → resposta HTTP                                  | Não precisei escrever nada para isso                          |

---

## 9. Perguntas prováveis e respostas curtas

### As 4 perguntas do teste

**"Se adicionarmos uma terceira (ou quarta) API, o que muda?"**
Só o `apis.ts`: entra mais um item na lista, com nome, URL e como converter a
resposta. Service, controller e formato da resposta não mudam.

**"O que acontece quando uma API demora 30 segundos?"**
Ninguém espera 30s. Depois de 3s o `AbortSignal.timeout` cancela a chamada e o
código tenta a próxima API. O pior caso da requisição inteira é 9s (3 × 3s).

**"E quando todas estão fora?"**
`503`, com o motivo de cada API na mensagem. Se todas só demoraram, `504`.

**"Se der erro em produção, como a gente descobre o que aconteceu?"**
Pelo log. Toda tentativa gera uma linha com a API, o CEP, o tempo e o motivo:
```
WARN [CepService] viacep falhou para o CEP 01001000 em 3001ms: viacep demorou mais de 3000ms
LOG  [CepService] brasilapi respondeu o CEP 01001000 em 120ms
```
E a resposta de sucesso tem o campo `api`, dizendo quem respondeu.

**"Timeout não é a mesma coisa que 404. Como você trata?"**
Cada problema vira uma exceção diferente (seção 5.5). Timeout faz tentar a próxima
API; nunca vira 404. E o 404 só sai quando **todas** as APIs dizem que o CEP não
existe.

### Round-robin

**"O round-robin é por requisição ou por tentativa?"**
Por requisição. `ordemDasApis()` é chamado uma vez só, no começo do `for`.

**"E se duas requisições chegarem ao mesmo tempo?"**
Não colidem. O JS roda uma coisa de cada vez e as três linhas do `ordemDasApis()`
não têm `await` no meio.

**"Se eu trocar o service para `Scope.REQUEST`, o que acontece?"**
O round-robin para de funcionar. Instância nova a cada requisição,
`proximaPosicao` sempre 0, sempre o ViaCEP primeiro.

**"Round-robin não é a mesma coisa que failover?"**
Não. Round-robin escolhe por onde a lista começa; failover é seguir para a próxima
quando uma falha.

### Erros

**"Por que o `AbortSignal.timeout` é criado dentro do `consultarApi`?"**
Para cada API ter os seus 3s. Se fosse um só, a primeira gastaria o tempo e as
outras já começariam estouradas.

**"Por que o 404 só sai quando todas concordam?"**
Porque as bases das APIs não são iguais. Um CEP novo pode estar numa e não na
outra; e uma API fora do ar talvez conhecesse o CEP.

**"Um 404 de uma API conta como 'API fora do ar'?"**
Não. A API respondeu, rápido e certo. Por isso o 404 tem um erro próprio
(`NotFoundException`) e é testado antes do `!resposta.ok`.

**"E se a API devolver HTML, ou um JSON sem os campos esperados?"**
O `resposta.json()` ou o `converter` lança erro, o `catch` do loop pega, e o código
tenta a próxima API.

**"Por que não tem um filtro de exceção customizado?"**
Porque as exceções prontas do Nest já viram o status HTTP certo. Um filtro seria
mais código para o mesmo resultado.

**"Por que `catch (erro: any)`?"**
O TypeScript trata o erro do `catch` como `unknown`. Com `any` dá para ler
`erro.message` e `erro.name`.

### Para fechar

**"O que você melhoraria com mais tempo?"**
- Um **id por requisição** (`x-request-id`) para juntar todas as linhas de log de
  uma mesma requisição.
- **Logs em JSON**, mais fáceis de filtrar numa ferramenta de log.
- **Circuit breaker:** parar de chamar por um tempo uma API que está falhando
  sempre.
- **Cache:** CEP quase nunca muda, daria para guardar as respostas.
- **Tempo limite configurável** por variável de ambiente.
- **Testes e2e**, com o servidor de pé fazendo requisições HTTP de verdade.

---

## 10. Vocabulário das variáveis

| Variável         | Onde                                     | O que guarda                                                                                         |
| ---------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `proximaPosicao` | `cep.service.ts:20`                      | Posição da API que começa a próxima consulta. **Única variável que muda com o tempo.** Sobrevive entre requisições porque o service é singleton |
| `TEMPO_LIMITE_MS` | `cep.service.ts:13`                     | 3000. Tempo máximo de **cada** API                                                                   |
| `cepRecebido`    | `cep.service.ts:22`                      | O que o cliente digitou, com traço ou espaço                                                         |
| `cep`            | `cep.service.ts:24`                      | Só os números. Usado na validação, nas URLs e nos logs                                               |
| `erros`          | `cep.service.ts:29`                      | Acumulador: o erro de cada API que falhou                                                            |
| `api`            | `cep.service.ts:31`                      | A API da volta atual do loop (um item de `APIS_DE_CEP`)                                              |
| `inicio`         | `cep.service.ts:32`                      | A hora em que a tentativa começou, para medir quanto ela demorou                                     |
| `endereco`       | `cep.service.ts:34`                      | O endereço já no formato único                                                                       |
| `motivos`        | `cep.service.ts:49`                      | As mensagens de todos os erros juntas numa frase só                                                              |
| `resposta`       | `cep.service.ts:67`                      | A resposta do `fetch` (status + corpo)                                                               |
| `inicio` (outro) | `cep.service.ts:102`                     | **Cuidado: mesmo nome, outra coisa.** Aqui é a posição onde a lista desta requisição começa          |
| `APIS_DE_CEP`    | `apis.ts:22`                             | A lista das APIs. A ordem é a ordem base do round-robin                                              |
| `dados`          | `apis.ts` (em cada `converter`)          | O JSON cru que a API devolveu                                                                        |
| `fetchFalso`     | `cep.service.spec.ts:48`                 | O `fetch` de mentira dos testes, que anota as chamadas                                               |

---

## Checklist de resiliência (decorar)

| Situação         | O que acontece                                                                 |
| ---------------- | ------------------------------------------------------------------------------ |
| Uma API demora   | Cada API tem 3s (`AbortSignal.timeout`). Passou disso, é falha e vai para a próxima |
| Uma API falha    | Failover: tenta a próxima, na mesma requisição                                 |
| Todas falham     | `503` com o motivo de cada uma (ou `504` se todas só demoraram)                |
| CEP não existe   | `404`, só quando **todas** disseram que não existe                             |
| CEP malformado   | `400`, sem chamar nenhuma API                                                  |
| Carga            | Round-robin: cada requisição começa por uma API diferente                     |
| Pior caso        | `3s × 3 APIs` = 9s                                                             |

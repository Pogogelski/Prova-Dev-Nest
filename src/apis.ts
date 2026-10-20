// Formato único que a nossa API devolve, não importa qual API externa respondeu.
export interface Endereco {
  cep: string;
  logradouro: string;
  complemento: string;
  bairro: string;
  cidade: string;
  estado: string;
}

// Tudo que o service precisa saber de uma API externa:
// o nome, a URL e como converter a resposta dela para o nosso formato.
export interface ApiDeCep {
  nome: string;
  url: (cep: string) => string;
  // Retorna null quando a API diz que o CEP não existe.
  converter: (dados: any) => Endereco | null;
}

// Para adicionar uma nova API, basta colocar mais um item nesta lista.
// O service, o controller e o formato da resposta não mudam.
export const APIS_DE_CEP: ApiDeCep[] = [
  {
    nome: 'viacep',
    url: (cep) => `https://viacep.com.br/ws/${cep}/json/`,
    converter: (dados) => {
      // O ViaCEP não usa 404: responde 200 com { "erro": true }.
      if (dados.erro) return null;
      return {
        cep: dados.cep.replace('-', ''),
        logradouro: dados.logradouro,
        complemento: dados.complemento,
        bairro: dados.bairro,
        cidade: dados.localidade,
        estado: dados.uf,
      };
    },
  },
  {
    nome: 'brasilapi',
    url: (cep) => `https://brasilapi.com.br/api/cep/v1/${cep}`,
    converter: (dados) => ({
      cep: dados.cep.replace('-', ''),
      logradouro: dados.street,
      complemento: '', // a BrasilAPI não devolve complemento
      bairro: dados.neighborhood,
      cidade: dados.city,
      estado: dados.state,
    }),
  },
  {
    nome: 'awesomeapi',
    url: (cep) => `https://cep.awesomeapi.com.br/json/${cep}`,
    converter: (dados) => ({
      cep: dados.cep.replace('-', ''),
      logradouro: dados.address,
      complemento: '', // a AwesomeAPI não devolve complemento
      bairro: dados.district,
      cidade: dados.city,
      estado: dados.state,
    }),
  },
];

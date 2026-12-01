# 👗 ZYRA — Assistente de Vestuário Inteligente para Daltônicos

O **ZYRA** é um aplicativo mobile desenvolvido como Trabalho de Conclusão de Curso (TCC), com o objetivo de auxiliar pessoas com daltonismo na escolha e combinação de roupas de forma autônoma, utilizando inteligência artificial, visão computacional e design inclusivo.

---

## 🎯 Objetivo

O projeto busca reduzir a dependência de terceiros na escolha de vestimentas, promovendo:

- Autonomia
- Inclusão
- Confiança
- Expressão pessoal

---

## 💡 Problema

Pessoas com daltonismo enfrentam dificuldades como:

- Identificar cores corretamente
- Combinar roupas com segurança
- Dependência de terceiros
- Insegurança na tomada de decisão

O ZYRA surge como uma solução tecnológica para esse problema.

---

## 🚀 Funcionalidades principais

- 📸 **Identificação de cores em tempo real** pela câmera, com o nome da cor e o símbolo **ColorADD** (também serve na loja, na hora de comprar)
- 👕 **Armário virtual**: a peça é cadastrada a partir de uma foto, e a IA descreve categoria, cor, tecido e ocasiões
- 💬 **Chat de looks**: a pessoa pede um look por ocasião ("look para trabalhar amanhã") e recebe uma combinação só com as próprias peças, considerando a previsão do tempo
- 🖼️ **Galeria de looks salvos**
- 🎨 **Guia do código ColorADD**, usado com autorização do autor, Miguel Neiva
- ♿ **Interface acessível**: a cor nunca é informada só pela cor (nome + símbolo + alto contraste, WCAG 2.2)
- 🔒 **Privacidade**: consentimento para o dado de saúde (LGPD), política de privacidade, termos de uso e exclusão da conta pelo app

---

## 🧠 Tecnologias utilizadas

### 📱 Front-end (este repositório)

- React Native 0.88 com Expo SDK 58
- TypeScript

### ⚙️ Back-end ([`imt-tcc-zyra-back`](https://github.com/sophiasissi/imt-tcc-zyra-back))

- Node.js com NestJS
- PostgreSQL com Prisma

### ☁️ Infraestrutura

- AWS Cognito (login), S3 (fotos) e SES (e-mails)

### 🤖 Inteligência Artificial

- OpenAI (gpt-4.1-mini): descrição da peça e interpretação do pedido no chat
- Motor de regras próprio para montar o look

### 👁️ Visão Computacional ([`imt-tcc-zyra-vision`](https://github.com/sophiasissi/imt-tcc-zyra-vision))

- Python com FastAPI
- OpenCV e k-means (cor), CLIP (validação da peça) e U2-Net (remoção do fundo)

---

## 🧩 Arquitetura

O projeto segue uma arquitetura modular:

```txt
App mobile (Expo / React Native)
   │                          │
   │ câmera, com o login      │ conta, armário, chat
   ▼                          ▼
Visão (FastAPI)  ◄────────  Back (NestJS)
 ├── cor (OpenCV)   chave     ├── AWS Cognito (login)
 ├── CLIP             do      ├── AWS S3 (fotos)
 ├── U2-Net          back     ├── PostgreSQL (Prisma)
 └── OpenAI (peça)            ├── OpenAI (chat)
                              └── Open-Meteo (clima)
```

A câmera fala direto com a visão, para a cor aparecer a cada 0,8 s sem passar pelo back. A visão só atende quem está logado no app ou o back.

---

## ▶️ Como rodar

Pré-requisitos: Node 24, o app **Expo Go** (SDK 58) no celular, e o back e a visão rodando no computador (instruções nos READMEs de cada um).

```bash
npm install
cp .env.example .env   # e troque o IP pelo do computador
npx expo start -c
```

Leia o QR code com o celular, que precisa estar na mesma rede do computador.

Qualidade: `npx tsc --noEmit` e `npm run lint`.

---

## 📚 Materiais complementares relevantes

Nesta seção estão reunidos materiais de pesquisa, prototipação e validação utilizados no desenvolvimento do ZYRA.

- 🎨 **Protótipo e referências visuais no Figma**  
  [Acessar Figma — TCC Inspo](https://www.figma.com/design/zSlcUogmas3ukHHtIR27fx/TCC_Inspo?node-id=56-2&p=f&t=saabz0kWLiSOqaBN-0)

- 🔎 **Pesquisa desk**  
  [Acessar pesquisa desk](https://acrobat.adobe.com/id/urn:aaid:sc:US:e3f2a9a1-f783-405c-a5eb-7708a72b0325?x_api_client_id=chrome_extension_viewer&x_api_client_location=share)

- 📊 **Formulário de pesquisa com pessoas daltônicas**  
  [Acessar resultados do formulário](https://mauabr-my.sharepoint.com/:x:/g/personal/23_01044-4_maua_br/IQDwaqIcvZ_ISb8gSx4_KZBKASqmjQZQeaQyCbFQND9ycYg?e=HdtG5W)

- 📈 **Análise SWOT do projeto**  
  [Acessar análise SWOT](https://mauabr-my.sharepoint.com/:w:/g/personal/23_01044-4_maua_br/IQB0iqsarnKMS44-1o0vLkZZAQEAUT8YTOq6XJ8HN-79KOA?e=dRjaDA)

- 🎨 **Entrevista — ColorADD, com Miguel Neiva**  
  [Acessar entrevista](https://acrobat.adobe.com/id/urn:aaid:sc:US:ecffefdc-201e-4a1e-b550-21e923edd0b1?x_api_client_id=chrome_extension_viewer&x_api_client_location=share)

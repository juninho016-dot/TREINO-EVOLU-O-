# LC Unhas e Beleza — lembretes e cancelamento (Firebase)

Este backend foi preparado para trabalhar com o **Realtime Database que o app já usa**. Ele não substitui o app, não mexe no Plano VIP e não envia mensagens enquanto os segredos do WhatsApp não forem configurados.

## O que o código implementa

- Agendador no fuso `America/Sao_Paulo`, executado a cada minuto.
- Procura reservas em `adminBookings/AAAA-MM-DD/HH:MM` que estejam a aproximadamente duas horas do atendimento.
- Envia um template aprovado pela Meta com botões de resposta rápida SIM e NÃO.
- Evita disparos duplicados usando `reminderStatus` (`sending`, `sent`, `failed`).
- SIM registra confirmação sem cancelar.
- NÃO registra cancelamento e, em uma atualização multipath do Realtime Database, remove o bloqueio em `publicSlots` e o registro privado do cliente. O listener já existente no app recebe a vaga liberada.
- Não resposta não cancela a reserva.
- O histórico profissional fica em `adminBookings`, marcado como cancelado.

## Integração ainda necessária antes de ativar

1. O agendamento atual ainda não grava `whatsappOptIn: true`. O agendador exige esse campo explicitamente para não enviar mensagens sem consentimento. Antes de ativar, adicionar uma autorização clara no formulário e gravar o campo tanto em `privateBookings` quanto em `adminBookings`.
2. Criar e aprovar na Meta um template com quatro variáveis no corpo (nome, data, hora, serviço) e dois botões de resposta rápida. Os payloads dos botões precisam ser dinâmicos e seguir `LC|SIM|{{date}}|{{time}}` e `LC|NAO|{{date}}|{{time}}` (os valores reais são montados pelo backend).
3. Criar os segredos Firebase Functions:
   - `WHATSAPP_TOKEN`
   - `WHATSAPP_PHONE_NUMBER_ID`
   - `WHATSAPP_VERIFY_TOKEN`
   - `WHATSAPP_APP_SECRET`
   - `WHATSAPP_TEMPLATE_NAME`
   - `WHATSAPP_TEMPLATE_LANG` (por exemplo `pt_BR`)
4. Publicar as Functions e cadastrar a URL `whatsappWebhook` como webhook na Meta, assinando mensagens.
5. Testar primeiro com números autorizados da proprietária, incluindo SIM, NÃO, resposta duplicada, reserva cancelada e ausência de resposta.

## Implantação

Na raiz do repositório, com Firebase CLI instalado e projeto correto selecionado:

```bash
cd functions
npm install
cd ..
firebase deploy --only functions
```

A primeira implantação do agendador pode solicitar ativação de faturamento/Cloud Scheduler no projeto Firebase/Google Cloud. Não publique credenciais no GitHub.

## Importante

- Nenhuma regra do Realtime Database foi alterada.
- Nenhuma página pública ou painel foi alterado.
- As Functions ainda não foram implantadas no projeto Firebase e não executam no momento.
- O horário usa UTC-03:00 de São Paulo.
- A política de falta após o horário não é executada por este código; a ausência de resposta mantém a reserva, conforme solicitado.


## Aviso push de novo agendamento — Painel LB

Foi acrescentado um envio de notificação push para o celular da profissional, inclusive quando o Painel LB estiver fechado. O gatilho observa apenas a criação de um registro em `adminBookings/{data}/{horário}`; não altera o agendamento dos clientes nem as regras do Realtime Database.

### O que falta configurar no Firebase antes de funcionar fora do painel

1. Em Firebase Console → Configurações do projeto → Cloud Messaging → Web Push certificates, gerar/copiar a chave pública VAPID.
2. Colar essa chave em `FCM_VAPID_KEY` no arquivo `lc-unhas/admin.html`, substituindo o texto `COLE_A_CHAVE_PUBLICA_VAPID_AQUI`.
3. Confirmar que Cloud Messaging está habilitado no projeto.
4. Na raiz do repositório, executar `firebase deploy --only functions` com a conta/projeto correto. A implantação pode exigir plano Blaze/billing no Google Cloud.
5. No celular da Luciana, atualizar/reinstalar o Painel LB, entrar com a conta autorizada e tocar em **ATIVAR AVISOS NO CELULAR**. No iPhone, o Painel LB precisa estar instalado na Tela de Início e a permissão deve ser concedida.

O token push é gravado pelo callable `registerAdminPushToken`, que valida o telefone autenticado da profissional. O envio usa Firebase Admin Messaging; não expõe credenciais no navegador. Tokens inválidos são removidos automaticamente.

### Teste obrigatório após implantação

- Com o painel fechado, fazer um agendamento de teste no app de cliente.
- Confirmar que o iPhone/Android da Luciana recebe o push com nome, serviço, data e hora.
- Fazer outro teste com data futura para confirmar que o aviso chega no momento da reserva, e não no dia do atendimento.

**Estado:** código preparado, mas push só ficará ativo depois de colar a VAPID pública, implantar as Functions e ativar a permissão no aparelho. Não declarar o recurso como testado antes do teste real.

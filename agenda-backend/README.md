# LC Unhas e Beleza — integração de agenda e WhatsApp

Esta pasta prepara a integração sem alterar a página pública ainda.

## Arquitetura escolhida
- Supabase: banco de dados centralizado para as reservas.
- Supabase Edge Functions: API segura, webhook de respostas e envio programado.
- WhatsApp Business Platform (Cloud API da Meta): envio e recebimento de mensagens.

## Regras de negócio
- A reserva guarda nome, telefone, serviço, preço e data/hora.
- Duas horas antes, enviar modelo aprovado pela Meta pedindo confirmação.
- Resposta SIM: status `confirmed`.
- Resposta NÃO: status `cancelled`; o horário volta a ficar disponível.
- Sem resposta: manter reservado. Se houver falta, registrar `no_show`; a taxa de 50% é calculada sobre o preço salvo na reserva.
- Não cobrar taxa automaticamente nem tratar silêncio como cancelamento.
- Só enviar WhatsApp quando a cliente consentir com esse contato no formulário.

## Configuração necessária (não colocar segredos no GitHub nem no HTML)
1. Criar um projeto Supabase e executar `supabase/migrations/202612250001_lc_bookings.sql`.
2. Criar/validar a conta WhatsApp Business na Meta e habilitar a Cloud API.
3. Criar e aprovar um template de mensagem de confirmação (mensagem iniciada pela empresa).
4. Configurar no Supabase os secrets: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANG`.
5. Configurar o webhook da Meta para a URL da função `whatsapp-webhook`, assinando eventos de mensagens.
6. Implantar as funções e agendar `send-reminders` para executar a cada minuto.

## Antes de ativar
- Confirmar o fuso de atendimento (America/Sao_Paulo).
- Fazer testes com um número autorizado da proprietária.
- Exibir no formulário o consentimento de receber mensagens de confirmação.
- Não expor a chave service role no navegador.
- A taxa de 50% precisa estar claramente informada e aceita pela cliente no momento da reserva; a aplicação apenas registra a falta e o valor correspondente.

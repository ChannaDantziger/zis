import { Container, Paper, Stack, Stepper, Text, Title } from '@mantine/core';

const steps = ['מוצרים', 'תאריך', 'משלוח', 'הקדשה', 'תשלום'];

export function PaymentPreviewPage() {
  return <Container size="sm" py="xl"><Stack gap="lg">
    <Title order={1}>פרטי ההזמנה</Title>
    <Stepper active={steps.length - 1} size="xs" aria-label="שלבי ההזמנה">
      {steps.map((label) => <Stepper.Step key={label} label={label} />)}
    </Stepper>
    <Title order={2}>תשלום מאובטח</Title>
    <Paper withBorder radius="md" display="grid" style={{ width: 'min(100%, 420px)', aspectRatio: '1', placeItems: 'center' }}>
      <Text size="xl" fw={700}>I credit</Text>
    </Paper>
  </Stack></Container>;
}

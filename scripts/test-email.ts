import { Resend } from 'resend';
import 'dotenv/config';

const resend = new Resend(process.env.RESEND_API_KEY);

async function testEmail() {
  const { data, error } = await resend.emails.send({
    from: `Munimuni Resort <${process.env.RESEND_FROM_EMAIL}>`,
    to: ['hinlogkhenyshi@gmail.com'],
    subject: 'Resend Test',
    html: `
      <h1>It works! 🎉</h1>
      <p>This email was sent through Resend.</p>
    `,
  });

  if (error) {
    console.error('Failed:', error);
    return;
  }

  console.log('Sent:', data);
}

testEmail();

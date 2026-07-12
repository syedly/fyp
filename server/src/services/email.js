const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT || '587'),
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
});

async function sendQuizShareEmail(toEmails, quizId, senderName) {
  const link = `${process.env.CLIENT_URL}/quiz/${quizId}/take`;
  await transporter.sendMail({
    from: process.env.EMAIL_FROM,
    to: toEmails.join(','),
    subject: `${senderName} shared a quiz with you on EduPulse`,
    html: `<p>${senderName} invited you to take a quiz.</p><p><a href="${link}">Click here to take the quiz</a></p>`,
  });
}

module.exports = { sendQuizShareEmail };

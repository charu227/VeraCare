#  VeraCare – AI-Powered Healthcare Platform

VeraCare is an AI-powered digital healthcare platform designed to make healthcare services more accessible, efficient, and convenient. It brings patients, doctors, and hospitals together through an integrated healthcare solution.

##  Key Features

- **Patient Dashboard:** Access healthcare services and manage patient information.
- **Doctor Dashboard:** Manage appointments, patient records, and consultations.
- **Hospital Dashboard:** Hospital management and verification workflow.
- **Appointment Booking:** Simplified digital appointment management.
- **AI Prescription Decoder:** Helps patients understand medical prescriptions using AI.
- **E-Prescription:** Digital prescription creation and management.
- **Medical Reports:** Access patient reports and medical information.
- **Smart Referral System:** Digital referral workflow for healthcare professionals.
- **Medicine Ordering:** Medicine ordering interface.
- **Blood Bank:** Blood bank-related functionality.
- **Follow-up Automation:** Helps manage patient follow-up reminders.

##  Tech Stack

- HTML5
- CSS3
- JavaScript
- Firebase
- Anthropic API
- Leaflet Maps
- Font Awesome

##  Project Structure

```text
VeraCare/
├── index.html
├── css/
│   └── style.css
├── js/
│   ├── app.js
│   ├── rx-decoder.js
│   ├── rx-lightbox.js
│   └── blood-bank.js
├── api/
│   └── rx-decoder.js
├── assets/
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

##  Installation & Setup

1. Clone the repository:

```bash
git clone https://github.com/YOUR-USERNAME/VeraCare.git
```

2. Open the project folder:

```bash
cd VeraCare
```

3. Run the frontend using VS Code Live Server or another local web server.

4. Configure Firebase settings as required by the application.

5. For the AI Prescription Decoder, configure the `ANTHROPIC_API_KEY` environment variable on your deployment platform.

**Note:** The AI API requires the server-side endpoint in the `api/` directory. Live Server alone will not run this backend function.

##  Security

- Keep API keys in environment variables.
- Never expose secret API keys in frontend JavaScript.
- Configure Firebase Security Rules before production deployment.

##  Project Vision

VeraCare aims to simplify healthcare management by connecting patients, doctors, and hospitals through AI-powered tools and digital healthcare services.

##  Contributors

Developed as an innovative healthcare technology project.

---

⭐ If you find this project interesting, consider giving it a star!

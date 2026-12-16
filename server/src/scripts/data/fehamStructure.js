/**
 * Feham University academic structure (owner's sample data, 16 Dec 2026):
 * faculty → department → degree program → semester 1–8 → courses.
 * Loaded by `npm run seed:structure`; afterwards everything is managed from the Super Admin dashboard.
 */
const s = (text) => text.split(',').map((x) => x.trim()).filter(Boolean);

module.exports = [
  {
    name: 'Faculty of Computing & Information Technology', code: 'FCIT',
    departments: [
      {
        name: 'Department of Computer Science', code: 'CS', program: { name: 'BS Computer Science', code: 'BSCS' },
        semesters: [
          s('Programming Fundamentals, Functional English, Introduction to ICT, Islamic Studies'),
          s('Object-Oriented Programming, Discrete Structures, Calculus, Communication Skills, Pakistan Studies'),
          s('Data Structures & Algorithms, Digital Logic Design, Linear Algebra, Computer Organization'),
          s('Database Systems, Operating Systems, Software Engineering, Probability & Statistics, Computer Networks'),
          s('Artificial Intelligence, Theory of Automata, Web Technologies, Design & Analysis of Algorithms, Human Computer Interaction'),
          s('Compiler Construction, Computer Architecture, Information Security, Mobile Application Development, Professional Practices'),
          s('Final Year Project-I, Cloud Computing, Data Mining, Elective-I, Entrepreneurship'),
          s('Final Year Project-II, Distributed Systems, Elective-II, Elective-III, Ethics in Computing'),
        ],
      },
      {
        name: 'Department of Information Technology', code: 'IT', program: { name: 'BS Information Technology', code: 'BSIT' },
        semesters: [
          s('Introduction to IT, Programming Fundamentals, Functional English, Islamic Studies'),
          s('Object-Oriented Programming, Discrete Mathematics, Digital Logic Design, Communication Skills, Pakistan Studies'),
          s('Database Systems, Data Structures, Computer Networks, Web Development, Probability & Statistics'),
          s('Operating Systems, System Analysis & Design, IT Infrastructure, Software Engineering, Technical Writing'),
          s('Network Administration, Information Security, Mobile Application Development, Human Computer Interaction'),
          s('Cloud Computing, IT Project Management, Web Engineering, Database Administration, Professional Practices'),
          s('Final Year Project-I, Network Security, IT Service Management, Elective-I, Entrepreneurship'),
          s('Final Year Project-II, Enterprise Systems, IT Governance, Elective-II, Elective-III'),
        ],
      },
      {
        name: 'Department of Software Engineering', code: 'SE', program: { name: 'BS Software Engineering', code: 'BSSE' },
        semesters: [
          s('Programming Fundamentals, Calculus, Functional English, Introduction to Computing, Islamic Studies'),
          s('Object-Oriented Programming, Discrete Mathematics, Linear Algebra, Communication Skills, Pakistan Studies'),
          s('Data Structures & Algorithms, Software Requirements Engineering, Database Systems, Probability & Statistics, Computer Organization'),
          s('Software Design & Architecture, Operating Systems, Software Construction, Computer Networks, Technical Writing'),
          s('Software Quality Engineering, Software Testing, Web Engineering, Human Computer Interaction, Software Project Management'),
          s('Software Configuration Management, Software Metrics, Mobile Application Development, Information Security, Professional Practices'),
          s('Final Year Project-I, DevOps, Software Architecture, Elective-I, Entrepreneurship'),
          s('Final Year Project-II, Software Maintenance, Software Process Improvement, Elective-II, Elective-III'),
        ],
      },
    ],
  },
  {
    name: 'Faculty of Business & Management Sciences', code: 'FBMS',
    departments: [
      {
        name: 'Department of Business Administration', code: 'BA', program: { name: 'BBA', code: 'BBA' },
        semesters: [
          s('Introduction to Business, Principles of Management, Business Mathematics, Functional English, Islamic Studies'),
          s('Financial Accounting, Microeconomics, Business Communication, Computer Applications, Pakistan Studies'),
          s('Marketing Management, Macroeconomics, Business Statistics, Human Resource Management, Business Law'),
          s('Financial Management, Organizational Behavior, Cost Accounting, Business Research Methods, Entrepreneurship'),
          s('Operations Management, Consumer Behavior, Management Information Systems, Corporate Finance, Business Ethics'),
          s('Strategic Management, Supply Chain Management, Taxation, Marketing Research, E-Commerce'),
          s('Final Year Project-I, International Business, Project Management, Elective-I, Internship'),
          s('Final Year Project-II, Leadership & Change Management, Business Policy, Elective-II, Elective-III'),
        ],
      },
      {
        name: 'Department of Accounting & Finance', code: 'AF', program: { name: 'BS Accounting & Finance', code: 'BSAF' },
        semesters: [
          s('Introduction to Accounting, Business Mathematics, Introduction to Business, Functional English, Islamic Studies'),
          s('Financial Accounting-I, Microeconomics, Business Communication, Computer Applications, Pakistan Studies'),
          s('Financial Accounting-II, Business Statistics, Cost Accounting, Macroeconomics, Business Law'),
          s('Management Accounting, Financial Management, Taxation-I, Auditing-I, Business Research Methods'),
          s('Corporate Finance, Taxation-II, Auditing-II, Financial Reporting, Management Information Systems'),
          s('Investment Analysis, Advanced Accounting, Risk Management, Financial Markets, Accounting Information Systems'),
          s('Final Year Project-I, International Finance, Corporate Governance, Elective-I, Internship'),
          s('Final Year Project-II, Financial Statement Analysis, Strategic Financial Management, Elective-II, Elective-III'),
        ],
      },
      {
        name: 'Department of Commerce', code: 'COM', program: { name: 'BS Commerce', code: 'BSCOM' },
        semesters: [
          s('Introduction to Commerce, Financial Accounting-I, Business Mathematics, Functional English, Islamic Studies'),
          s('Financial Accounting-II, Microeconomics, Business Communication, Computer Applications, Pakistan Studies'),
          s('Cost Accounting, Business Statistics, Macroeconomics, Business Law, Principles of Management'),
          s('Taxation, Auditing, Financial Management, Marketing Management, Business Research Methods'),
          s('Advanced Accounting, Banking & Finance, Company Law, Human Resource Management, E-Commerce'),
          s('Corporate Accounting, International Trade, Investment Management, Business Ethics, Management Information Systems'),
          s('Final Year Project-I, Financial Reporting, Entrepreneurship, Elective-I, Internship'),
          s('Final Year Project-II, Strategic Management, Corporate Governance, Elective-II, Elective-III'),
        ],
      },
    ],
  },
  {
    name: 'Faculty of Law', code: 'FLAW',
    departments: [
      {
        name: 'Department of Law', code: 'LAW', program: { name: 'LLB', code: 'LLB' },
        semesters: [
          s('Introduction to Law, English Legal System, Functional English, Political Science, Islamic Studies'),
          s('Constitutional Law-I, Islamic Jurisprudence, Legal System of Pakistan, Pakistan Studies, Communication Skills'),
          s('Contract Law-I, Criminal Law-I, Law of Torts, Legal Research, Sociology'),
          s('Contract Law-II, Criminal Law-II, Constitutional Law-II, Property Law, Legal Writing'),
          s('Civil Procedure Code, Criminal Procedure Code, Law of Evidence, Family Law, Administrative Law'),
          s('Company Law, Public International Law, Labour Law, Environmental Law, Alternative Dispute Resolution'),
          s('Intellectual Property Law, Taxation Law, Banking Law, Moot Court, Legal Drafting'),
          s('Final Research Project, Human Rights Law, Cyber Law, Professional Ethics, Internship'),
        ],
      },
      {
        name: 'Department of Shariah & Law', code: 'SHL', program: { name: 'LLB Shariah & Law', code: 'LLBSL' },
        semesters: [
          s('Introduction to Shariah, Introduction to Law, Arabic Language-I, Functional English, Islamic Studies'),
          s('Islamic Jurisprudence-I, Constitutional Law, Arabic Language-II, Pakistan Studies, Legal System of Pakistan'),
          s('Islamic Jurisprudence-II, Contract Law, Criminal Law, Principles of Tafseer, Legal Research'),
          s('Family Law, Islamic Constitutional Thought, Law of Evidence, Hadith Studies, Legal Writing'),
          s('Islamic Banking Law, Civil Procedure, Criminal Procedure, Comparative Law, Property Law'),
          s('Public International Law, Islamic Finance, Human Rights, Administrative Law, ADR'),
          s('Final Year Project-I, Islamic Legal Theory, Corporate Law, Elective-I, Internship'),
          s('Final Year Project-II, Contemporary Shariah Issues, Legal Ethics, Elective-II, Elective-III'),
        ],
      },
      {
        name: 'Department of Legal Studies', code: 'LS', program: { name: 'BS Legal Studies', code: 'BSLS' },
        semesters: [
          s('Introduction to Law, Political Science, Functional English, Islamic Studies, Pakistan Studies'),
          s('Legal System of Pakistan, Constitutional Studies, Sociology, Communication Skills, Legal Research'),
          s('Contract Law, Criminal Law, Law of Torts, Human Rights, Research Methods'),
          s('Property Law, Family Law, Administrative Law, Law of Evidence, Legal Writing'),
          s('Civil Justice System, Criminal Justice System, Business Law, Public International Law, Legal Drafting'),
          s('Cyber Law, Environmental Law, Labour Law, Alternative Dispute Resolution, Comparative Law'),
          s('Final Year Project-I, Legal Aid & Advocacy, Governance & Law, Elective-I, Internship'),
          s('Final Year Project-II, Contemporary Legal Issues, Professional Ethics, Elective-II, Elective-III'),
        ],
      },
    ],
  },
  {
    name: 'Faculty of Islamic Studies', code: 'FIS',
    departments: [
      {
        name: 'Department of Quran & Tafseer', code: 'QT', program: { name: 'BS Quran & Tafseer', code: 'BSQT' },
        semesters: [
          s('Introduction to Quran, Arabic Language-I, Islamic Studies, Functional English, Pakistan Studies'),
          s('Quran Translation-I, Arabic Language-II, Quranic Grammar, Seerah Studies, Communication Skills'),
          s('Principles of Tafseer-I, Quran Translation-II, Quranic Sciences, Arabic Morphology, Islamic History-I'),
          s('Principles of Tafseer-II, Classical Tafseer, Quranic Exegesis, Islamic Jurisprudence-I, Research Methods'),
          s('Modern Tafseer, Quranic Linguistics, Hadith Studies, Islamic Jurisprudence-II, Academic Writing'),
          s('Comparative Tafseer, Quranic Studies, Contemporary Quranic Issues, Islamic Philosophy, Arabic Literature'),
          s('Final Year Project-I, Advanced Tafseer, Quranic Research, Elective-I, Internship'),
          s('Final Year Project-II, Contemporary Quranic Interpretation, Quranic Sciences Seminar, Elective-II, Elective-III'),
        ],
      },
      {
        name: 'Department of Hadith & Sunnah', code: 'HS', program: { name: 'BS Hadith & Sunnah', code: 'BSHS' },
        semesters: [
          s('Introduction to Hadith, Arabic Language-I, Islamic Studies, Functional English, Pakistan Studies'),
          s('Hadith Studies-I, Arabic Language-II, Seerah Studies, Quran Studies, Communication Skills'),
          s('Principles of Hadith-I, Hadith Text Studies, Islamic History-I, Arabic Grammar, Islamic Jurisprudence-I'),
          s('Principles of Hadith-II, Hadith Compilation, Hadith Authentication, Islamic History-II, Research Methods'),
          s('Classical Hadith Collections, Hadith Interpretation, Islamic Jurisprudence-II, Hadith Terminology, Academic Writing'),
          s('Contemporary Hadith Studies, Comparative Hadith, Hadith Criticism, Islamic Ethics, Arabic Literature'),
          s('Final Year Project-I, Advanced Hadith Research, Hadith Narrators, Elective-I, Internship'),
          s('Final Year Project-II, Contemporary Sunnah Issues, Hadith Research Seminar, Elective-II, Elective-III'),
        ],
      },
      {
        name: 'Department of Islamic History & Civilization', code: 'IHC', program: { name: 'BS Islamic History', code: 'BSIH' },
        semesters: [
          s('Introduction to Islamic History, Arabic Language-I, World History, Functional English, Islamic Studies'),
          s('History of Early Islam, Arabic Language-II, Islamic Civilization, Pakistan Studies, Communication Skills'),
          s('Umayyad Period, Abbasid Period, Islamic Geography, Historical Research, Islamic Art & Architecture'),
          s('Muslim Spain, Ottoman History, Muslim Rule in South Asia, Arabic Literature, Academic Writing'),
          s('Islamic Intellectual History, Muslim Contributions to Science, Sufi History, Comparative Civilization, Research Methods'),
          s('Modern Muslim World, History of Islamic Institutions, Colonialism & Muslim Societies, Islamic Political History, Cultural Studies'),
          s('Final Year Project-I, Contemporary Islamic History, Historical Documents, Elective-I, Internship'),
          s('Final Year Project-II, Islamic Heritage Studies, Modern Muslim Societies, Elective-II, Elective-III'),
        ],
      },
    ],
  },
];

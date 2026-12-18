# Phase 2 screenshots

Captured from the running local stack (embedded PostgreSQL, API on :4000, web on :3000) with `npm run screenshots` on a Linux CI runner using Playwright Chromium, dark theme, reduced motion.
Phone viewport: 390 x 844. Laptop viewport: 1440 x 900. Full-page PNGs, one set per screen.

| File                                                         | Size (bytes) |
| ------------------------------------------------------------ | -----------: |
| [forgot-password-laptop.png](forgot-password-laptop.png)     |       165226 |
| [forgot-password-phone.png](forgot-password-phone.png)       |        80214 |
| [home-laptop.png](home-laptop.png)                           |       133612 |
| [home-phone.png](home-phone.png)                             |       137957 |
| [login-laptop.png](login-laptop.png)                         |       164218 |
| [login-phone.png](login-phone.png)                           |        80978 |
| [onboarding-laptop.png](onboarding-laptop.png)               |       206203 |
| [onboarding-phone.png](onboarding-phone.png)                 |       193622 |
| [public-profile-laptop.png](public-profile-laptop.png)       |       169083 |
| [public-profile-phone.png](public-profile-phone.png)         |       106215 |
| [register-laptop.png](register-laptop.png)                   |       197240 |
| [register-phone.png](register-phone.png)                     |       118016 |
| [reset-password-laptop.png](reset-password-laptop.png)       |       171681 |
| [reset-password-phone.png](reset-password-phone.png)         |        86028 |
| [settings-account-laptop.png](settings-account-laptop.png)   |        98076 |
| [settings-account-phone.png](settings-account-phone.png)     |        87127 |
| [settings-data-laptop.png](settings-data-laptop.png)         |        96180 |
| [settings-data-phone.png](settings-data-phone.png)           |        82529 |
| [settings-privacy-laptop.png](settings-privacy-laptop.png)   |       119362 |
| [settings-privacy-phone.png](settings-privacy-phone.png)     |       110530 |
| [settings-profile-laptop.png](settings-profile-laptop.png)   |       165132 |
| [settings-profile-phone.png](settings-profile-phone.png)     |       159051 |
| [settings-sessions-laptop.png](settings-sessions-laptop.png) |       101091 |
| [settings-sessions-phone.png](settings-sessions-phone.png)   |        73738 |
| [verify-email-laptop.png](verify-email-laptop.png)           |       178416 |
| [verify-email-phone.png](verify-email-phone.png)             |        91187 |

Start the app locally: `npm install` then `npm run stack:local`, open http://localhost:3000, log in with `mira@kismet.local` / `kismet-demo-password`.

Note: the hosted preview browser in the build session could not reach localhost, so these screenshots were captured on the CI runner against the same local stack.

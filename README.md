<a id="readme-top"></a>

[![Forks][forks-shield]][forks-url]
[![Stargazers][stars-shield]][stars-url]
[![Issues][issues-shield]][issues-url]
[![License][license-shield]][license-url]

<br />
<div align="center">
  <a href="https://github.com/khgngx/Study-Room-Booking--ReactNative">
    <img src="assets/vku-logo.png" alt="Logo" width="80" height="80">
  </a>

  <h3 align="center">VKU Study Room Booking</h3>

  <p align="center">
    A React Native + Expo mobile app for booking group-study rooms and computer labs on the VKU campus (Mini-Project 2, Cross-platform Programming).
    <br />
    <a href="https://github.com/khgngx/Study-Room-Booking--ReactNative"><strong>Explore the docs »</strong></a>
    <br />
    <br />
    <a href="https://github.com/khgngx/Study-Room-Booking--ReactNative/issues/new?labels=bug">Report Bug</a>
    &middot;
    <a href="https://github.com/khgngx/Study-Room-Booking--ReactNative/issues/new?labels=enhancement">Request Feature</a>
  </p>
</div>

<details>
  <summary>Table of Contents</summary>
  <ol>
    <li>
      <a href="#about-the-project">About The Project</a>
      <ul>
        <li><a href="#built-with">Built With</a></li>
        <li><a href="#architecture">Architecture</a></li>
      </ul>
    </li>
    <li>
      <a href="#getting-started">Getting Started</a>
      <ul>
        <li><a href="#prerequisites">Prerequisites</a></li>
        <li><a href="#installation">Installation</a></li>
      </ul>
    </li>
    <li><a href="#usage">Usage</a></li>
    <li><a href="#roadmap">Roadmap</a></li>
    <li><a href="#contributing">Contributing</a></li>
    <li><a href="#license">License</a></li>
    <li><a href="#contact">Contact</a></li>
    <li><a href="#collaborators">Collaborators</a></li>
    <li><a href="#acknowledgments">Acknowledgments</a></li>
  </ol>
</details>

## About The Project

**VKU Study Room Booking** provides role-based workflows for **Students**, **Lab Staff**, and **Facility Managers** with local persistence, a conflict-free booking engine, QR check-in passes, local notifications, and a manager analytics dashboard.

### Key Features

| Area | Capabilities |
|---|---|
| Room discovery | `FlatList` of memoized room cards with a 7h–21h day timeline + live "now" marker, 7-day date strip, "free now" toggle, room-type chips, search, and building/capacity/equipment filters |
| Booking | Multi-slot selection (up to 4 bookings/day by default), custom `HH:mm` times, pure conflict engine (`src/domain/conflict.ts`), and QR booking pass |
| State & Notifications | Zustand stores persisted via AsyncStorage + local `expo-notifications` reminder 15 minutes before check-in |
| Lab staff | Building-scoped shift list, QR/manual check-in, no-show marking, area-locked maintenance toggle |
| Facility manager | Room CRUD with device photo picker, role & building assignment, 7/14/30-day usage charts, UTF-8 CSV export for Google Sheets, usage policy |
| Accounts & Presence | Profile avatar upload and top-right presence pill (*Trực tiếp*, *Đang bận*, *Không hoạt động*) |

<p align="right"><a href="#readme-top"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/top-dark.svg"><img src=".github/assets/top-light.svg" width="26" height="26" alt="Back to top"></picture></a></p>

### Built With

* [![React Native][RN-shield]][RN-url]
* [![Expo][Expo-shield]][Expo-url]
* [![TypeScript][TS-shield]][TS-url]
* [![Zustand][Zustand-shield]][Zustand-url]

<p align="right"><a href="#readme-top"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/top-dark.svg"><img src=".github/assets/top-light.svg" width="26" height="26" alt="Back to top"></picture></a></p>

### Architecture

The app follows **Clean Architecture** with strict layer boundaries (`domain/` and `application/` never import React, Expo, or Zustand):

```txt
src/
  domain/           Pure TypeScript: entities, slots, conflict engine, room status, check-in rules, permissions, stats, repository & reminder interfaces
  application/      Use cases (CreateBooking, CancelBooking, CheckIn, MarkNoShow, ChangePresence, CancelUpcomingForRoom) + unit tests with fake repositories
  data/             AsyncStorage repository implementations (compatible with `vku-*` keys), schema migration mappers, seed data, ExpoReminderService
  di/               Composition root wiring domain interfaces to concrete implementations and use cases
  services/         Platform adapters: expo-notifications wrapper, image picking/storage, CSV export, dialogs, web phone frame
  presentation/
    components/     Design-system UI components
    hooks/          UI hooks (useCurrentUser, usePresence, useResolvedTheme, useStoresHydrated)
    i18n/           Vietnamese / English localization
    navigation/     React Navigation; three role-wired tabs (Phòng, Lịch của tôi, Cá nhân)
    screens/        auth / student / staff / manager / shared
    store/          Zustand UI state stores subscribed to repositories and delegating mutations to use cases
    theme/          Design tokens (Inter typography, Airbnb-inspired system via getdesign.md)
```

<p align="right"><a href="#readme-top"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/top-dark.svg"><img src=".github/assets/top-light.svg" width="26" height="26" alt="Back to top"></picture></a></p>

## Getting Started

### Prerequisites

* Node.js 18+
* Expo Go app (Android / iOS) or an emulator

### Installation

1. Clone the repository
   ```sh
   git clone https://github.com/khgngx/Study-Room-Booking--ReactNative.git
   cd Study-Room-Booking--ReactNative
   ```
2. Install dependencies
   ```sh
   npm install
   ```
3. Start the Expo dev server
   ```sh
   npx expo start
   ```
   Scan the QR code with Expo Go (Android) or the Camera app (iOS).

#### Scripts

| Command | Purpose |
|---|---|
| `npm start` | Start the Expo dev server |
| `npm test` | Run the Jest test suite |
| `npm run typecheck` | Run TypeScript typechecking (`tsc --noEmit`) |

<p align="right"><a href="#readme-top"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/top-dark.svg"><img src=".github/assets/top-light.svg" width="26" height="26" alt="Back to top"></picture></a></p>

## Usage

Demo accounts (password: `123456`):

| Role | Email |
|---|---|
| Student | `sv@vku.udn.vn` |
| Lab staff (buildings A, B) | `staff@vku.udn.vn` |
| Facility manager | `manager@vku.udn.vn` |

> **Known limitations:** All data is stored locally on the device (no backend), accounts use mock demo credentials, and room photos are placeholders from `picsum.photos`.

<p align="right"><a href="#readme-top"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/top-dark.svg"><img src=".github/assets/top-light.svg" width="26" height="26" alt="Back to top"></picture></a></p>

## AI Assistant

Students can book by typing or saying what they need ("đặt phòng 6 người chiều mai từ 2 đến 4 giờ, có máy chiếu"). Tap the ✨ button on the room list. Three Hugging Face models run in a pipeline behind the `AiService` interface:

1. **Speech to text**: Whisper small. Web records with MediaRecorder; iOS and Android with `expo-audio`.
2. **Intent**: XLM-RoBERTa fine-tuned on 1,700 generated sentences (92.3% alone, 94.2% combined with a keyword baseline, on 104 hand-written test sentences). Date, time, group size, building and equipment are filled in by rules.
3. **Room ranking**: multilingual MiniLM embeddings over the room descriptions, after hard filters (capacity, equipment, maintenance) and an availability check.

The assistant only proposes rooms. Nothing is booked or cancelled until the student confirms, and then the same `CreateBooking` / `CancelBooking` use cases run. If `EXPO_PUBLIC_AI_SERVICE_URL` is unset or the service is down, it falls back to rules. See [`ai-service/README.md`](ai-service/README.md) to run or deploy the model API, and [`ml/`](ml/) for the evaluation.

## Roadmap

- [x] Student room discovery, timeline, and conflict-free booking
- [x] Lab staff QR check-in and area-scoped maintenance toggle
- [x] Facility manager room CRUD, analytics dashboard, and CSV export
- [x] Jest smoke & screen tests
- [ ] Connect to a shared backend API for multi-device booking sync

See the [open issues](https://github.com/khgngx/Study-Room-Booking--ReactNative/issues) for a full list of proposed features and known issues.

<p align="right"><a href="#readme-top"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/top-dark.svg"><img src=".github/assets/top-light.svg" width="26" height="26" alt="Back to top"></picture></a></p>

## Contributing

Contributions are welcome!

1. Fork the Project
2. Create your Feature Branch (`git checkout -b feature/AmazingFeature`)
3. Commit your Changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the Branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request


<p align="right"><a href="#readme-top"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/top-dark.svg"><img src=".github/assets/top-light.svg" width="26" height="26" alt="Back to top"></picture></a></p>

## License

Distributed under the license specified in `LICENSE`. See `LICENSE` for more information.

<p align="right"><a href="#readme-top"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/top-dark.svg"><img src=".github/assets/top-light.svg" width="26" height="26" alt="Back to top"></picture></a></p>

## Contact

Nguyen Van Khang - [@khgngx](https://github.com/khgngx)

Project Link: [https://github.com/khgngx/Study-Room-Booking--ReactNative](https://github.com/khgngx/Study-Room-Booking--ReactNative)

<p align="right"><a href="#readme-top"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/top-dark.svg"><img src=".github/assets/top-light.svg" width="26" height="26" alt="Back to top"></picture></a></p>

## Collaborators

<p>
  <a href="https://github.com/khgngx"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/khgngx-dark.png"><img src=".github/assets/khgngx-light.png" width="140" alt="Khang (@khgngx)"></picture></a>&nbsp;&nbsp;&nbsp;<a href="https://antigravity.google/"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/anti-dark.png"><img src=".github/assets/anti-light.png" width="140" alt="Anti (Antigravity)"></picture></a>&nbsp;&nbsp;&nbsp;<a href="https://claude.ai/"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/claude-dark.png"><img src=".github/assets/claude-light.png" width="140" alt="Claude (Claude Code)"></picture></a>
</p>

<p align="right"><a href="#readme-top"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/top-dark.svg"><img src=".github/assets/top-light.svg" width="26" height="26" alt="Back to top"></picture></a></p>

## Acknowledgments

* [Expo](https://expo.dev/)
* [getdesign.md](https://getdesign.md/airbnb/design-md) (design tokens reference)
* [Best-README-Template](https://github.com/othneildrew/Best-README-Template)

<p align="right"><a href="#readme-top"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/top-dark.svg"><img src=".github/assets/top-light.svg" width="26" height="26" alt="Back to top"></picture></a></p>

[forks-shield]: https://img.shields.io/github/forks/khgngx/Study-Room-Booking--ReactNative.svg?style=for-the-badge
[forks-url]: https://github.com/khgngx/Study-Room-Booking--ReactNative/network/members
[stars-shield]: https://img.shields.io/github/stars/khgngx/Study-Room-Booking--ReactNative.svg?style=for-the-badge
[stars-url]: https://github.com/khgngx/Study-Room-Booking--ReactNative/stargazers
[issues-shield]: https://img.shields.io/github/issues/khgngx/Study-Room-Booking--ReactNative.svg?style=for-the-badge
[issues-url]: https://github.com/khgngx/Study-Room-Booking--ReactNative/issues
[license-shield]: https://img.shields.io/github/license/khgngx/Study-Room-Booking--ReactNative.svg?style=for-the-badge
[license-url]: https://github.com/khgngx/Study-Room-Booking--ReactNative/blob/main/LICENSE
[RN-shield]: https://img.shields.io/badge/React_Native-20232A?style=for-the-badge&logo=react&logoColor=61DAFB
[RN-url]: https://reactnative.dev/
[Expo-shield]: https://img.shields.io/badge/Expo-000020?style=for-the-badge&logo=expo&logoColor=white
[Expo-url]: https://expo.dev/
[TS-shield]: https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white
[TS-url]: https://www.typescriptlang.org/
[Zustand-shield]: https://img.shields.io/badge/Zustand-443E38?style=for-the-badge&logo=react&logoColor=white
[Zustand-url]: https://zustand-demo.pmnd.rs/

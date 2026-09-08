Of course. Here is the complete, consolidated specification in a single document. This version incorporates all refinements and serves as a single source of truth for development.

-----

## **Telehealth System Specification: Final Consolidated Document**

This document provides the complete technical and functional requirements for a stateful, enterprise-grade telehealth video platform.

### **1. System Architecture Overview**

The architecture is designed for a robust and native-like user experience. The core principles are:

  * **API-Driven Orchestration:** A central **Backend API Server** manages the entire lifecycle of a call, acting as the single source of truth for call state, business logic, and data logging.
  * **Doctor-Initiated, Patient-Connected:** The doctor initiates the call from a web interface. This triggers the Backend to send a high-priority push notification to the patient's mobile device. The patient's app then establishes the connection back to the doctor.
  * **Direct-Routing Signaling:** A **Signaling Server** uses WebSockets to manage authenticated connections. It directly routes WebRTC session negotiation messages (offers, answers, ICE candidates) between the two specific parties in a call, avoiding a "room-based" model.
  * **State-Driven UI:** All client applications (doctor and patient) are state-driven. The UI is initialized and updated based on data from API calls, WebSocket messages, and WebRTC events, ensuring a consistent and predictable user experience.
  * **Peer-to-Peer Media:** The audio and video streams are directly exchanged between the clients in an encrypted, peer-to-peer connection, facilitated by STUN/TURN servers for network traversal.

-----

### **2. Key User Experience Features**

  * **Pre-Call Check ("Green Room"):** Before a call connects, both users enter a check screen to verify camera/microphone functionality, test network quality, and confirm permissions. This proactively reduces technical issues.
  * **In-Call Heads-Up Display (HUD):** A real-time overlay on the video stream provides key information like an elapsed call timer and a network quality indicator.
  * **Intelligent Reconnection:** The system automatically attempts to reconnect users if their network connection drops momentarily, improving call resilience.
  * **Detailed Analytics:** The backend logs key quality-of-service metrics for every call to facilitate monitoring and continuous improvement.

-----

### **3. Doctor's Web Application**

This is the professional, web-based interface for the healthcare provider. It is launched with the context of a specific patient, ready for a call.

#### **3.1. Functional Requirements**

  * **R-D1:** The application **must** load with a pre-selected `patientId` and immediately fetch and display that patient's relevant information from the Backend API.
  * **R-D2:** The application **must** present a clear "Start Call" button to initiate the session.
  * **R-D3:** The UI **must** present a **Pre-Call Check** view after clicking "Start Call" to verify permissions, camera/mic functionality, and network quality.
  * **R-D4:** Upon passing the check, the application **must** make an API call to the backend to begin the call sequence and transition to a "Ringing" state.
  * **R-D5:** The application **must** establish and maintain an authenticated WebSocket connection to the Signaling Server for the duration of the call.
  * **R-D6:** The application **must** handle the WebRTC peer connection lifecycle: receive an `offer`, create an `answer`, and exchange ICE candidates.
  * **R-D7:** The UI **must** display an **In-Call HUD** with a call timer and network quality indicator.
  * **R-D8:** The doctor **must** have in-call controls to mute/unmute their microphone and end the call.
  * **R-D9:** The application **must** include a simple **text chat** panel for supplementary communication.
  * **R-D10:** If the call is being recorded, a clear, persistent visual indicator **must** be displayed.
  * **R-D11:** The UI **must** clearly reflect all call states: Ready, Pre-Call Check, Ringing, Connected, Reconnecting, Ended, and Failed.

#### **3.2. Error Handling & Graceful Degradation**

| Error Condition | Trigger | System Response | UI / User Feedback |
| :--- | :--- | :--- | :--- |
| **Pre-Call Check Failure** | User denies permissions or network test is poor. | The call initiation is paused. | 🔴 Clear instructions are shown: "Please enable your camera to proceed" or "Your network connection is unstable." User can retry the check. |
| **API Failure** | The `POST /api/calls/initiate` call fails. | The call attempt is aborted. | 🔴 A notification: "Could not start the call. Please try again." The "Start Call" button is re-enabled. |
| **Patient No Answer** | A 45-second client-side timer expires before an `offer` is received. | Client notifies the backend and terminates the session. | 🟠 The "Ringing..." status changes to "Patient did not answer." View provides a "Close" or "Try Again" option. |
| **Patient Declines** | Backend notifies the client that the patient declined. | The session is terminated. | 🟠 The "Ringing..." status changes to "Patient declined the call." A "Close" button is shown. |
| **Signaling Disconnect** | WebSocket connection is lost. | Attempt to reconnect for 10 seconds. | 🟡 A "Reconnecting..." indicator appears. If it fails, the call is marked as failed. |
| **WebRTC Failure** | `RTCPeerConnection` state transitions to `failed`. | Call is terminated. Client notifies the backend. | 🔴 Message displayed: "Failed to establish a secure connection with the patient." |

-----

### **4. Patient Mobile Application**

A hybrid application with a native shell for OS integration and a WebView for WebRTC communication.

#### **4.1. Functional Requirements**

  * **R-P1 (Native):** The app **must** receive high-priority push notifications (PushKit/FCM).
  * **R-P2 (Native):** Upon receiving a call notification, the app **must** display a native full-screen incoming call UI (CallKit/Custom Activity).
  * **R-P3 (Native):** The user **must** be able to "Accept" or "Decline" the call from the native UI. Declining notifies the backend.
  * **R-P4 (Native):** Upon acceptance, the native shell **must** launch a WebView, passing the `callId` and `patientToken` in the URL.
  * **R-P5 (WebView):** The WebView **must** present a **Pre-Call Check** view to verify permissions, camera, and network before connecting.
  * **R-P6 (WebView):** The WebView **must** use the token to authenticate with the Signaling Server.
  * **R-P7 (WebView):** The WebView **must** initiate the WebRTC connection by creating an `offer` and sending it to the doctor.
  * **R-P8 (WebView):** The WebView **must** display the **In-Call HUD** (timer, quality indicator).
  * **R-P9 (WebView):** The app **must** handle momentary network loss by attempting to **reconnect** for up to 30 seconds.
  * **R-P10 (Bridge):** The WebView **must** communicate critical state changes (`CONNECTED`, `HUNG_UP`, `FAILED`, `PRECALL_FAILED`) back to the native shell via a JavaScript Bridge.

#### **4.2. Error Handling & Graceful Degradation**

| Error Condition | Trigger | System Response | UI / User Feedback |
| :--- | :--- | :--- | :--- |
| **Pre-Call Check Failure** | User denies permissions or network test fails. | WebView sends `PRECALL_FAILED` to the native shell. Call is aborted. | 🔴 WebView displays the error. The native shell closes the call view with an alert. |
| **WebView Load Failure** | WebView fails to load the URL (no internet). | Native shell detects the failure and aborts the call. | 🔴 Native alert: "Could not connect. Please check your internet connection." |
| **Invalid Token** | `patientToken` is expired or invalid. | Signaling Server rejects the connection. WebView sends `AUTH_FAILED` to the native shell. | 🔴 WebView displays: "Your session has expired." The native shell closes the view. |
| **WebRTC Failure** | `RTCPeerConnection` state becomes `failed`. | WebView sends `WEBRTC_FAILED` to the native shell. Backend is notified. | 🔴 Message displayed: "Could not establish a secure connection." |

-----

### **5. Backend & Signaling Servers**

The authoritative core of the system.

#### **5.1. Functional Requirements**

  * **R-S1 (Signaling):** **Must** require token authentication for all WebSocket connections.
  * **R-S2 (Signaling):** **Must** maintain an in-memory map of `userId` to active `socketId` for direct message routing.
  * **R-S3 (Signaling):** **Must** parse incoming messages and forward the payload to the specified `targetId`.
  * **R-S4 (Signaling):** **Must** gracefully handle abrupt client disconnections by clearing them from the active user map.
  * **R-B1 (Backend):** **Must** provide secure RESTful endpoints for call management (`initiate`, `terminate`, etc.).
  * **R-B2 (Backend):** **Must** integrate with APNs and FCM to send high-priority push notifications.
  * **R-B3 (Backend):** **Must** provide an endpoint (`/api/calls/{callId}/analytics`) for clients to post-call quality metrics.
  * **R-B4 (Backend):** **Must** be the source of truth for business logic, such as call recording settings and appointment durations.

-----

### **6. API & Signaling Protocol Summary**

#### **6.1. Key REST API Endpoints**

  * `POST /api/calls/initiate`: Starts the call flow.
  * `POST /api/calls/{callId}/terminate`: Records the end of a call.
  * `POST /api/calls/{callId}/analytics`: Submits post-call quality data.
  * `GET /api/patients/{patientId}`: Fetches patient data for the doctor's UI.

#### **6.2. Signaling Server Events**

All messages are JSON objects.

  * **Offer (Patient -\> Doctor):**
    ```json
    {
      "event": "webrtc-offer",
      "payload": { "targetId": "d456", "sdp": { ... } }
    }
    ```
  * **Answer (Doctor -\> Patient):**
    ```json
    {
      "event": "webrtc-answer",
      "payload": { "targetId": "p123", "sdp": { ... } }
    }
    ```
  * **ICE Candidate (Peer -\> Peer):**
    ```json
    {
      "event": "ice-candidate",
      "payload": { "targetId": "d456", "candidate": { ... } }
    }
    ```
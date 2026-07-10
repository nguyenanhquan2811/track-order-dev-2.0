import { Suspense } from "react";
import RegisterForm from "./RegisterForm";
import Script from "next/script";

export default function RegisterRoutePage() {

    return (
        <>
            <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" strategy="afterInteractive" />
            <Suspense fallback={<main>Đang tải...</main>}>
                <RegisterForm />

            </Suspense>
        </>

    );
}

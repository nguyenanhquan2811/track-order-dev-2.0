import { Suspense } from "react";
import RegisterForm from "./RegisterForm";

export const dynamic = "force-dynamic";

export default function RegisterRoutePage() {

    return (
        <>
            <Suspense fallback={<main>Đang tải...</main>}>
                <RegisterForm />
            </Suspense>
        </>
    );
}

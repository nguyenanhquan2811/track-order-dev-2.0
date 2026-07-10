import { Suspense } from "react";
import RegisterForm from "./RegisterForm";

export default function RegisterRoutePage() {

    return (
        <>
            <Suspense fallback={<main>Đang tải...</main>}>
                <RegisterForm />

            </Suspense>
        </>

    );
}

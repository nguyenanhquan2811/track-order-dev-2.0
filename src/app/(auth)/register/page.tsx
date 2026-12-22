import { Suspense } from "react";
import Loading from "@/shared/components/Loading";
import RegisterForm from "./RegisterForm";

export const dynamic = "force-dynamic";

export default function RegisterRoutePage() {

    return (
        <>
            <Suspense fallback={<main><Loading variant="section" label="Đang tải..." /></main>}>
                <RegisterForm />
            </Suspense>
        </>
    );
}

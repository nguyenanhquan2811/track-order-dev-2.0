"use client";
import styled, { keyframes } from 'styled-components';

const Container = styled.div`
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background-color: rgba(0, 0, 0, 0.5);
    z-index: 1000;
    display: flex;
    align-items: center;
    justify-content: center;
`;

const Spin = keyframes`
    0% {
        transform: rotate(0deg);
    }

    100% {
        transform: rotate(360deg);
    }
`;

const Spinner = styled.svg`
    width: 5rem;
    height: 5rem;
    display: inline-block;
    vertical-align: middle;
    margin-right: 0.25rem;
    animation: ${Spin} 0.7s linear infinite; 
`;

const Dash = keyframes`       
    0% {
        stroke-dashoffset: 150;
    }

    50% {
        stroke-dashoffset: 75;
    }

    100% {
        stroke-dashoffset: 0;
    }
`;
const Path = styled.circle`
    stroke: var(--color-primary, #2563eb);
    stroke-linecap: round;
    stroke-dasharray: 150;
    stroke-dashoffset: 150;
    animation: ${Dash} 1.5s ease-in-out infinite;
`;


export default function Loading() {
    return (
        <Container>
            <Spinner viewBox="0 0 50 50" xmlns="http://www.w3.org/2000/svg">
                <Path cx="25" cy="25" r="20" fill="none" strokeWidth="10" />
            </Spinner>
        </Container>
    )
}
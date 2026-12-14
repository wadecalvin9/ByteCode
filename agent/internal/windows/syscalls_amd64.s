// +build amd64

// func DoSyscall(ssn uint32, args ...uintptr) uint32
TEXT ·DoSyscall(SB), $0-36
    MOVL ssn+0(FP), AX       // SSN (32-bit) into AX
    MOVQ args_base+8(FP), SI // SI = pointer to uintptr array
    MOVQ args_len+16(FP), CX // CX = number of args

    // Reserve shadow space (32 bytes) + space for extra 7 args (56 bytes) = 88 bytes
    // We round up to 96 for stack alignment
    SUBQ $96, SP

    CMPQ CX, $0
    JE do_syscall
    MOVQ 0(SI), R10          // Arg1 (replaces RCX for syscall)

    CMPQ CX, $1
    JE do_syscall
    MOVQ 8(SI), DX           // Arg2 (RDX is DX in Go assembly)

    CMPQ CX, $2
    JE do_syscall
    MOVQ 16(SI), R8          // Arg3

    CMPQ CX, $3
    JE do_syscall
    MOVQ 24(SI), R9          // Arg4

    // Copy remaining args (5 through 11) to the stack if present
    CMPQ CX, $4
    JLE do_syscall
    MOVQ 32(SI), R11;  MOVQ R11, 32(SP)  // Arg5

    CMPQ CX, $5
    JLE do_syscall
    MOVQ 40(SI), R11;  MOVQ R11, 40(SP)  // Arg6

    CMPQ CX, $6
    JLE do_syscall
    MOVQ 48(SI), R11;  MOVQ R11, 48(SP)  // Arg7

    CMPQ CX, $7
    JLE do_syscall
    MOVQ 56(SI), R11;  MOVQ R11, 56(SP)  // Arg8

    CMPQ CX, $8
    JLE do_syscall
    MOVQ 64(SI), R11;  MOVQ R11, 64(SP)  // Arg9

    CMPQ CX, $9
    JLE do_syscall
    MOVQ 72(SI), R11;  MOVQ R11, 72(SP)  // Arg10

    CMPQ CX, $10
    JLE do_syscall
    MOVQ 80(SI), R11;  MOVQ R11, 80(SP)  // Arg11

do_syscall:
    SYSCALL

    ADDQ $96, SP             // Restore stack
    MOVL AX, ret+32(FP)
    RET

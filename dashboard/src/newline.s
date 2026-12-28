# usize find_newline(const u8 *text, usize length)
# Where the first line ends, or `length` when it doesn't. Looks at 16 bytes at a time and never reads past the end.
    .text
    .p2align 4
    .globl  gateway_find_newline
gateway_find_newline:
    xor     eax, eax
    mov     ecx, 0x0a0a0a0a
    movd    xmm0, ecx
    pshufd  xmm0, xmm0, 0
2:
    lea     rdx, [rax + 16]
    cmp     rdx, rsi
    ja      4f
    movdqu  xmm1, [rdi + rax]
    pcmpeqb xmm1, xmm0
    pmovmskb ecx, xmm1
    test    ecx, ecx
    jnz     3f
    mov     rax, rdx
    jmp     2b
3:
    bsf     ecx, ecx
    add     rax, rcx
    ret
4:
    cmp     rax, rsi
    jae     5f
    cmp     byte ptr [rdi + rax], 10
    je      5f
    inc     rax
    jmp     4b
5:
    ret

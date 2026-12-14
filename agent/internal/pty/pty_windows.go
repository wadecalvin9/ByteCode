//go:build windows
// +build windows

package pty

import (
	"fmt"
	"os"
	"sync"
	"syscall"
	"unsafe"

	"bytecode-agent/internal/windows"
)

const (
	extendedStartupInfoPresent        = 0x00080000
	procThreadAttributePseudoConsole  = 0x00020016
	infiniteTimeout                   = 0xFFFFFFFF
)

var (
	procCreatePseudoConsole                = windows.Kernel32.NewProc("CreatePseudoConsole")
	procResizePseudoConsole                = windows.Kernel32.NewProc("ResizePseudoConsole")
	procClosePseudoConsole                 = windows.Kernel32.NewProc("ClosePseudoConsole")
	procInitializeProcThreadAttributeList  = windows.Kernel32.NewProc("InitializeProcThreadAttributeList")
	procUpdateProcThreadAttribute          = windows.Kernel32.NewProc("UpdateProcThreadAttribute")
	procDeleteProcThreadAttributeList      = windows.Kernel32.NewProc("DeleteProcThreadAttributeList")
)

type startupInfoEx struct {
	StartupInfo   syscall.StartupInfo
	AttributeList unsafe.Pointer
}

type conptyBackend struct {
	hpc     syscall.Handle
	inFile  *os.File
	outFile *os.File
	proc    syscall.Handle
	thread  syscall.Handle
	once    sync.Once
}

func packCoord(cols, rows int) uintptr {
	return uintptr(uint32(uint16(cols)) | (uint32(uint16(rows)) << 16))
}

func startBackend(shell string, cols, rows int) (backend, error) {
	if err := procCreatePseudoConsole.Find(); err != nil {
		return nil, fmt.Errorf("ConPTY unavailable: %w", err)
	}

	var inRead, inWrite syscall.Handle
	var outRead, outWrite syscall.Handle

	if err := syscall.CreatePipe(&inRead, &inWrite, nil, 0); err != nil {
		return nil, fmt.Errorf("create input pipe: %w", err)
	}
	if err := syscall.CreatePipe(&outRead, &outWrite, nil, 0); err != nil {
		syscall.CloseHandle(inRead)
		syscall.CloseHandle(inWrite)
		return nil, fmt.Errorf("create output pipe: %w", err)
	}

	var hpc syscall.Handle
	r1, _, callErr := procCreatePseudoConsole.Call(
		packCoord(cols, rows),
		uintptr(inRead),
		uintptr(outWrite),
		0,
		uintptr(unsafe.Pointer(&hpc)),
	)
	// Parent no longer needs the child ends once ConPTY owns them
	syscall.CloseHandle(inRead)
	syscall.CloseHandle(outWrite)

	if r1 != 0 {
		syscall.CloseHandle(inWrite)
		syscall.CloseHandle(outRead)
		return nil, fmt.Errorf("CreatePseudoConsole failed (0x%x): %v", r1, callErr)
	}

	var attrListSize uintptr
	procInitializeProcThreadAttributeList.Call(0, 1, 0, uintptr(unsafe.Pointer(&attrListSize)))
	attrBuf := make([]byte, attrListSize)
	attrList := unsafe.Pointer(&attrBuf[0])

	ok, _, err := procInitializeProcThreadAttributeList.Call(
		uintptr(attrList),
		1,
		0,
		uintptr(unsafe.Pointer(&attrListSize)),
	)
	if ok == 0 {
		procClosePseudoConsole.Call(uintptr(hpc))
		syscall.CloseHandle(inWrite)
		syscall.CloseHandle(outRead)
		return nil, fmt.Errorf("InitializeProcThreadAttributeList: %v", err)
	}

	ok, _, err = procUpdateProcThreadAttribute.Call(
		uintptr(attrList),
		0,
		procThreadAttributePseudoConsole,
		uintptr(hpc),
		unsafe.Sizeof(hpc),
		0,
		0,
	)
	if ok == 0 {
		procDeleteProcThreadAttributeList.Call(uintptr(attrList))
		procClosePseudoConsole.Call(uintptr(hpc))
		syscall.CloseHandle(inWrite)
		syscall.CloseHandle(outRead)
		return nil, fmt.Errorf("UpdateProcThreadAttribute: %v", err)
	}

	var siEx startupInfoEx
	siEx.StartupInfo.Cb = uint32(unsafe.Sizeof(siEx))
	siEx.StartupInfo.Flags = syscall.STARTF_USESTDHANDLES
	siEx.AttributeList = attrList

	cmdLine := "cmd.exe"
	if shell == "powershell" || shell == "pwsh" {
		cmdLine = "powershell.exe -NoLogo"
	}
	cmdPtr, err := syscall.UTF16PtrFromString(cmdLine)
	if err != nil {
		procDeleteProcThreadAttributeList.Call(uintptr(attrList))
		procClosePseudoConsole.Call(uintptr(hpc))
		syscall.CloseHandle(inWrite)
		syscall.CloseHandle(outRead)
		return nil, err
	}

	var pi syscall.ProcessInformation
	err = syscall.CreateProcess(
		nil,
		cmdPtr,
		nil,
		nil,
		false,
		extendedStartupInfoPresent,
		nil,
		nil,
		&siEx.StartupInfo,
		&pi,
	)
	procDeleteProcThreadAttributeList.Call(uintptr(attrList))

	if err != nil {
		procClosePseudoConsole.Call(uintptr(hpc))
		syscall.CloseHandle(inWrite)
		syscall.CloseHandle(outRead)
		return nil, fmt.Errorf("CreateProcess: %w", err)
	}

	return &conptyBackend{
		hpc:     hpc,
		inFile:  os.NewFile(uintptr(inWrite), "conpty-in"),
		outFile: os.NewFile(uintptr(outRead), "conpty-out"),
		proc:    pi.Process,
		thread:  pi.Thread,
	}, nil
}

func (c *conptyBackend) Read(p []byte) (int, error) {
	return c.outFile.Read(p)
}

func (c *conptyBackend) Write(p []byte) (int, error) {
	return c.inFile.Write(p)
}

func (c *conptyBackend) Resize(cols, rows int) error {
	r1, _, err := procResizePseudoConsole.Call(uintptr(c.hpc), packCoord(cols, rows))
	if r1 != 0 {
		return fmt.Errorf("ResizePseudoConsole failed (0x%x): %v", r1, err)
	}
	return nil
}

func (c *conptyBackend) Wait() (int, error) {
	_, _ = syscall.WaitForSingleObject(c.proc, infiniteTimeout)
	var exitCode uint32
	err := syscall.GetExitCodeProcess(c.proc, &exitCode)
	return int(exitCode), err
}

func (c *conptyBackend) Close() error {
	c.once.Do(func() {
		procClosePseudoConsole.Call(uintptr(c.hpc))
		_ = c.inFile.Close()
		_ = c.outFile.Close()
		_ = syscall.TerminateProcess(c.proc, 0)
		_ = syscall.CloseHandle(c.thread)
		_ = syscall.CloseHandle(c.proc)
	})
	return nil
}
